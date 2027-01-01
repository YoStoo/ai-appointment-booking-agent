import { defaultLiveBusiness, sanitizeBusiness } from "./businesses";
import { TEST_BOOKING_TTL_MS, voiceCallerExemptFromCaps } from "./voice-limits";
import { DAILY_MESSAGES_PER_PHONE, DAILY_OUTBOUND_CAP } from "./live-copy";
import { sql } from "./db";
import type { Booking, BusinessProfile, ChatTurn, Lead } from "./types";

export async function getLiveBusiness(): Promise<BusinessProfile> {
  const rows = await sql<{ value: string }>("select value from app_settings where key = $1", [
    "business",
  ]);
  if (!rows[0]?.value) return defaultLiveBusiness();
  try {
    const profile = sanitizeBusiness(JSON.parse(rows[0].value));
    return profile;
  } catch {
    return defaultLiveBusiness();
  }
}

export async function saveLiveBusiness(profile: BusinessProfile): Promise<void> {
  await sql(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    ["business", JSON.stringify(profile)],
  );
}

export async function markCallProcessed(callSid: string): Promise<boolean> {
  const rows = await sql<{ call_sid: string }>(
    `insert into processed_calls (call_sid) values ($1)
     on conflict (call_sid) do nothing
     returning call_sid`,
    [callSid],
  );
  return rows.length > 0;
}

export async function markMessageProcessed(messageSid: string): Promise<boolean> {
  const rows = await sql<{ message_sid: string }>(
    `insert into processed_messages (message_sid) values ($1)
     on conflict (message_sid) do nothing
     returning message_sid`,
    [messageSid],
  );
  return rows.length > 0;
}

export async function unmarkMessageProcessed(messageSid: string): Promise<void> {
  await sql("delete from processed_messages where message_sid = $1", [messageSid]);
}

export async function allowPhoneTraffic(phone: string, direction: "inbound" | "outbound"): Promise<boolean> {
  const rows =
    direction === "inbound"
      ? await sql<{ inbound_count: number; outbound_count: number }>(
          `insert into phone_daily_usage (phone, day, inbound_count, outbound_count)
           values ($1, current_date, 1, 0)
           on conflict (phone, day) do update
             set inbound_count = phone_daily_usage.inbound_count + 1
           returning inbound_count, outbound_count`,
          [phone],
        )
      : await sql<{ inbound_count: number; outbound_count: number }>(
          `insert into phone_daily_usage (phone, day, inbound_count, outbound_count)
           values ($1, current_date, 0, 1)
           on conflict (phone, day) do update
             set outbound_count = phone_daily_usage.outbound_count + 1
           returning inbound_count, outbound_count`,
          [phone],
        );
  const usage = rows[0];
  if (!usage) return false;
  if (usage.inbound_count + usage.outbound_count > DAILY_MESSAGES_PER_PHONE) return false;

  if (direction === "outbound") {
    const totals = await sql<{ total: string }>(
      "select coalesce(sum(outbound_count), 0)::text as total from phone_daily_usage where day = current_date",
    );
    if (Number(totals[0]?.total ?? 0) > DAILY_OUTBOUND_CAP) return false;
  }
  return true;
}

export async function upsertConversation(phone: string, businessPhone: string): Promise<string> {
  const existing = await sql<{ id: string }>(
    `select id from conversations
     where phone = $1 and status = 'open'
     order by updated_at desc
     limit 1`,
    [phone],
  );
  if (existing[0]?.id) {
    await sql("update conversations set updated_at = now() where id = $1", [existing[0].id]);
    return existing[0].id;
  }
  const id = `cv-${crypto.randomUUID()}`;
  await sql(
    `insert into conversations (id, phone, business_phone, status, lead)
     values ($1, $2, $3, 'open', '{}'::jsonb)`,
    [id, phone, businessPhone],
  );
  return id;
}

export async function getConversation(id: string): Promise<{
  id: string;
  phone: string;
  lead: Lead;
  status: string;
} | null> {
  const rows = await sql<{ id: string; phone: string; lead: Lead; status: string }>(
    "select id, phone, lead, status from conversations where id = $1",
    [id],
  );
  return rows[0] ?? null;
}

export async function getLatestConversationByPhone(phone: string) {
  const rows = await sql<{ id: string; phone: string; lead: Lead; status: string }>(
    `select id, phone, lead, status from conversations
     where phone = $1
     order by updated_at desc
     limit 1`,
    [phone],
  );
  return rows[0] ?? null;
}

export async function getOpenConversationByPhone(phone: string) {
  const rows = await sql<{ id: string; phone: string; lead: Lead; status: string }>(
    `select id, phone, lead, status from conversations
     where phone = $1 and status = 'open'
     order by updated_at desc
     limit 1`,
    [phone],
  );
  return rows[0] ?? null;
}

export async function saveLead(id: string, lead: Lead, status = "open"): Promise<void> {
  await sql("update conversations set lead = $2::jsonb, status = $3, updated_at = now() where id = $1", [
    id,
    JSON.stringify(lead),
    status,
  ]);
}

export async function addMessage(
  conversationId: string,
  direction: "inbound" | "outbound",
  body: string,
): Promise<void> {
  await sql("insert into messages (conversation_id, direction, body) values ($1, $2, $3)", [
    conversationId,
    direction,
    body,
  ]);
}

export async function getHistory(conversationId: string): Promise<ChatTurn[]> {
  const rows = await sql<{ direction: string; body: string }>(
    "select direction, body from messages where conversation_id = $1 order by created_at asc, id asc",
    [conversationId],
  );
  return rows.map((row) => ({
    role: row.direction === "inbound" ? "customer" : "assistant",
    text: row.body,
  }));
}

export async function getBookingByConversation(conversationId: string): Promise<Booking | null> {
  const rows = await sql<BookingRow>(
    "select * from bookings where conversation_id = $1 order by created_at desc limit 1",
    [conversationId],
  );
  return rows[0] ? mapBooking(rows[0]) : null;
}

export async function updateBooking(conversationId: string, booking: Booking): Promise<Booking> {
  const current = await getBookingByConversation(conversationId);
  if (!current) return saveBooking(conversationId, booking);

  if (booking.slotStartIso !== current.slotStartIso) {
    const taken = await sql<{ id: string }>(
      "select id from bookings where slot_start = $1::timestamptz and id <> $2 limit 1",
      [booking.slotStartIso, current.id],
    );
    if (taken[0]) throw new Error("slot_taken");
  }

  await sql(
    `update bookings
     set customer_name = $2, issue = $3, location = $4, urgency = $5,
         slot_start = $6::timestamptz, slot_label = $7, summary = $8,
         progress_at = case when slot_start is distinct from $6::timestamptz then now() else progress_at end
     where id = $1`,
    [
      current.id,
      booking.customerName,
      booking.issue,
      booking.location,
      booking.urgency,
      booking.slotStartIso,
      booking.slotLabel,
      booking.summary,
    ],
  );
  return (await getBookingByConversation(conversationId)) ?? { ...booking, id: current.id };
}

export async function deleteBookingsForPhone(phone: string): Promise<void> {
  await sql("delete from bookings where customer_phone = $1", [phone]);
}

export async function deleteBooking(conversationId: string): Promise<Booking | null> {
  const current = await getBookingByConversation(conversationId);
  if (!current) return null;
  await sql("delete from bookings where id = $1", [current.id]);
  return current;
}

export async function inboundCountSinceBookingProgress(conversationId: string): Promise<number> {
  const rows = await sql<{ n: number }>(
    `select count(*)::int as n
     from messages m
     join bookings b on b.conversation_id = m.conversation_id
     where m.conversation_id = $1
       and m.direction = 'inbound'
       and m.created_at > coalesce(b.progress_at, b.created_at)`,
    [conversationId],
  );
  return rows[0]?.n ?? 0;
}

export async function isHandedOffToday(phone: string): Promise<boolean> {
  const rows = await sql<{ phone: string }>(
    "select phone from phone_handoffs where phone = $1 and day = current_date",
    [phone],
  );
  return rows.length > 0;
}

export async function claimHandoff(phone: string, reason: string): Promise<boolean> {
  const rows = await sql<{ phone: string }>(
    `insert into phone_handoffs (phone, day, reason)
     values ($1, current_date, $2)
     on conflict (phone, day) do nothing
     returning phone`,
    [phone, reason],
  );
  return rows.length > 0;
}

export async function phoneTrafficToday(phone: string): Promise<number> {
  const rows = await sql<{ inbound_count: number; outbound_count: number }>(
    "select inbound_count, outbound_count from phone_daily_usage where phone = $1 and day = current_date",
    [phone],
  );
  const usage = rows[0];
  return usage ? usage.inbound_count + usage.outbound_count : 0;
}

export async function lastOutboundBody(conversationId: string): Promise<string> {
  const rows = await sql<{ body: string }>(
    `select body from messages
     where conversation_id = $1 and direction = 'outbound'
     order by created_at desc, id desc
     limit 1`,
    [conversationId],
  );
  return rows[0]?.body ?? "";
}

export async function saveBooking(conversationId: string, booking: Booking): Promise<Booking> {
  const existing = await getBookingByConversation(conversationId);
  if (existing) return existing;

  const taken = await sql<{ id: string }>("select id from bookings where slot_start = $1::timestamptz limit 1", [
    booking.slotStartIso,
  ]);
  if (taken[0]) {
    throw new Error("slot_taken");
  }

  try {
    await sql(
      `insert into bookings (
        id, conversation_id, customer_name, customer_phone, issue, location, urgency, slot_start, slot_label, summary, is_test
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        booking.id,
        conversationId,
        booking.customerName,
        booking.customerPhone,
        booking.issue,
        booking.location,
        booking.urgency,
        booking.slotStartIso,
        booking.slotLabel,
        booking.summary,
        voiceCallerExemptFromCaps(booking.customerPhone),
      ],
    );
  } catch (error) {
    const raced = await getBookingByConversation(conversationId);
    if (raced) return raced;
    throw error;
  }
  return (await getBookingByConversation(conversationId)) ?? booking;
}

type BookingRow = {
  id: string;
  customer_name: string | null;
  customer_phone: string;
  issue: string | null;
  location: string | null;
  urgency: string | null;
  slot_start: string;
  slot_label: string;
  summary: string | null;
  created_at: string;
  is_test?: boolean | null;
};

function mapBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    customerName: row.customer_name || "Caller",
    customerPhone: row.customer_phone,
    issue: row.issue || "",
    location: row.location || "",
    urgency: row.urgency || "",
    slotLabel: row.slot_label,
    slotStartIso: new Date(row.slot_start).toISOString(),
    summary: row.summary || "",
    createdAt: new Date(row.created_at).toISOString(),
    isTest: Boolean(row.is_test) || voiceCallerExemptFromCaps(row.customer_phone),
  };
}

export async function purgeExpiredTestBookings(): Promise<void> {
  const cutoff = new Date(Date.now() - TEST_BOOKING_TTL_MS).toISOString();
  const expired = await sql<{ customer_phone: string }>(
    `delete from bookings
     where is_test = true
       and created_at < $1::timestamptz
     returning customer_phone`,
    [cutoff],
  );
  const phones = [...new Set(expired.map((row) => row.customer_phone))];
  for (const phone of phones) {
    await sql("update conversations set status = 'open', updated_at = now() where phone = $1 and status = 'booked'", [phone]);
  }
}

export async function releaseTestBookings(phone: string): Promise<void> {
  if (!voiceCallerExemptFromCaps(phone)) return;
  await purgeExpiredTestBookings();
  await sql("delete from bookings where customer_phone = $1 and is_test = true", [phone]);
  await sql("update conversations set status = 'open', updated_at = now() where phone = $1 and status = 'booked'", [phone]);
}

export async function listBookings(): Promise<Booking[]> {
  await purgeExpiredTestBookings();
  const rows = await sql<BookingRow>("select * from bookings order by created_at desc limit 50");
  return rows.map(mapBooking);
}

export async function listPublicBookings(): Promise<{ slotStartIso: string }[]> {
  await purgeExpiredTestBookings();
  const rows = await sql<{ slot_start: string }>(
    `select slot_start
     from bookings
     order by created_at desc
     limit 20`,
  );
  return rows.map((row) => ({
    slotStartIso: new Date(row.slot_start).toISOString(),
  }));
}

export async function listBookedSlotStarts(): Promise<string[]> {
  await purgeExpiredTestBookings();
  const rows = await sql<{ slot_start: string }>("select slot_start from bookings");
  return rows.map((row) => new Date(row.slot_start).toISOString());
}

export async function listRecentConversations(): Promise<
  { id: string; phone: string; status: string; lead: Lead; updatedAt: string }[]
> {
  const rows = await sql<{
    id: string;
    phone: string;
    status: string;
    lead: Lead;
    updated_at: string;
  }>("select id, phone, status, lead, updated_at from conversations order by updated_at desc limit 30");
  return rows.map((row) => ({
    id: row.id,
    phone: row.phone,
    status: row.status,
    lead: row.lead ?? {},
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export async function saveSetting(key: string, value: string): Promise<void> {
  await sql(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value`,
    [key, value],
  );
}

export async function readSetting(key: string): Promise<string> {
  const rows = await sql<{ value: string }>("select value from app_settings where key = $1", [key]);
  return rows[0]?.value ?? "";
}
