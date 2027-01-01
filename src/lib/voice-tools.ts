import { LIVE_TIME_ZONE } from "./live-copy";
import {
  getBookingByConversation,
  getLatestConversationByPhone,
  getLiveBusiness,
  listBookedSlotStarts,
  saveBooking,
  saveLead,
  updateBooking,
  upsertConversation,
} from "./live-store";
import { notifyOwnerOfBooking, notifyOwnerOfVoiceChange, notifyOwnerOfVoiceNote } from "./owner-notify";
import { normalizeStreetAddress } from "./address-hints";
import { isUsablePhone, toE164 } from "./phone";
import { formatSlotLabel, formatSlotLabelEs, generateSlots, hourKey } from "./slots";
import { resolveRequestedDay, resolveRequestedHour, slotDayStamp, slotHour } from "./voice-schedule";
import type { Booking } from "./types";

export type VoiceToolResult = Record<string, unknown>;

const OPEN_SLOT_HORIZON = 80;

export function missingBookingResult(): VoiceToolResult {
  return {
    ok: false,
    found: false,
    error: "not_found",
    instruction: "Say plainly: I don't see a booking under this number. Offer to make a new one.",
  };
}

export async function lookupBooking(phone: string): Promise<VoiceToolResult> {
  const normalized = phone.trim();
  if (!isUsablePhone(normalized)) return { ok: false, error: "caller_phone_missing" };
  const latest = await getLatestConversationByPhone(normalized);
  const existing = latest ? await getBookingByConversation(latest.id) : null;
  if (!latest || !existing || latest.status !== "booked") return missingBookingResult();
  return {
    ok: true,
    found: true,
    slotLabel: existing.slotLabel,
    slotStartIso: existing.slotStartIso,
    customerName: existing.customerName,
    issue: existing.issue,
    location: existing.location,
  };
}

export async function listOpenTimes(day = "", now = new Date()): Promise<VoiceToolResult> {
  const business = await getLiveBusiness();
  const slots = await openSlots(now);
  const requestedDay = resolveRequestedDay(day, now);
  const visible = requestedDay ? slots.filter((slot) => slotDayStamp(slot.startIso) === requestedDay) : slots;
  return {
    business: business.name,
    timeZone: LIVE_TIME_ZONE,
    hours: business.hoursLabel,
    day: requestedDay ?? "",
    slots: visible.map(publicSlot),
  };
}

export async function checkAppointmentTime(options: {
  day?: string;
  time?: string;
  slotStartIso?: string;
  now?: Date;
}): Promise<VoiceToolResult> {
  const now = options.now ?? new Date();
  const slots = await openSlots(now);
  const requestedDay = resolveRequestedDay(options.day ?? "", now);
  const requestedHour = options.slotStartIso ? slotHour(options.slotStartIso) : resolveRequestedHour(options.time ?? "");
  const daySlots = requestedDay ? slots.filter((slot) => slotDayStamp(slot.startIso) === requestedDay) : slots;
  const chosen = slots.find((slot) => {
    if (options.slotStartIso && hourKey(slot.startIso, LIVE_TIME_ZONE) === hourKey(options.slotStartIso, LIVE_TIME_ZONE)) {
      return true;
    }
    if (requestedHour === null) return false;
    if (requestedDay && slotDayStamp(slot.startIso) !== requestedDay) return false;
    return slotHour(slot.startIso) === requestedHour;
  });
  return {
    ok: true,
    open: Boolean(chosen),
    requestedDay: requestedDay ?? "",
    requestedHour: requestedHour ?? "",
    startIso: chosen?.startIso ?? "",
    label: chosen?.label ?? "",
    slots: (requestedDay ? daySlots : slots.slice(0, 12)).map(publicSlot),
  };
}

async function openSlots(now = new Date()) {
  const business = await getLiveBusiness();
  return generateSlots(business, LIVE_TIME_ZONE, now, OPEN_SLOT_HORIZON, await listBookedSlotStarts());
}

function publicSlot(slot: { startIso: string; label: string }) {
  return {
    startIso: slot.startIso,
    label: slot.label,
    labelEs: formatSlotLabelEs(new Date(slot.startIso), LIVE_TIME_ZONE),
  };
}

export async function resolveBookableSlot(slotStartIso: string, day = "", time = ""): Promise<string> {
  const direct = slotStartIso.trim();
  if (direct && !Number.isNaN(new Date(direct).getTime()) && direct.includes("T")) return direct;
  const checked = await checkAppointmentTime({ day, time: time || direct, slotStartIso: direct.includes("T") ? direct : "" });
  return typeof checked.startIso === "string" ? checked.startIso : "";
}

export async function bookAppointment(options: {
  phone: string;
  customerName: string;
  issue: string;
  location: string;
  urgency: string;
  slotStartIso: string;
  language?: string;
  callbackPhone?: string;
  notes?: string;
}): Promise<VoiceToolResult> {
  const phone = options.phone.trim();
  if (!isUsablePhone(phone)) {
    return { ok: false, error: "caller_phone_missing" };
  }

  const customerName = clip(options.customerName, 60);
  const issue = withNotes(clip(options.issue, 160), options.notes, options.callbackPhone, phone);
  const location = clip(normalizeStreetAddress(options.location), 120);
  const urgency = spokenUrgency(options.urgency);
  const slotStartIso = options.slotStartIso.trim();
  if (!customerName || !issue || !location || !urgency || !slotStartIso) {
    return {
      ok: false,
      error: "missing_details",
      needed: ["customer_name", "issue", "location", "urgency", "slot_start_iso"],
    };
  }

  const latest = await getLatestConversationByPhone(phone);
  const existing = latest ? await getBookingByConversation(latest.id) : null;
  if (existing && latest?.status === "booked") {
    if (hourKey(existing.slotStartIso, LIVE_TIME_ZONE) === hourKey(slotStartIso, LIVE_TIME_ZONE)) {
      if (options.notes?.trim()) {
        return updateBookingNote({ phone, notes: options.notes, language: options.language });
      }
      return bookedResult(existing, options.language, { alreadyBooked: true });
    }
    return rescheduleAppointment({
      phone,
      slotStartIso,
      language: options.language,
      notes: options.notes,
      callbackPhone: options.callbackPhone,
    });
  }

  const business = await getLiveBusiness();
  const open = await openSlots();
  const chosen = open.find((slot) => hourKey(slot.startIso, LIVE_TIME_ZONE) === hourKey(slotStartIso, LIVE_TIME_ZONE));
  if (!chosen) {
    return {
      ok: false,
      error: "slot_unavailable",
      slots: (await listOpenTimes(slotDayStamp(slotStartIso))).slots,
    };
  }

  const conversationId =
    latest && latest.status === "open" ? latest.id : await upsertConversation(phone, businessPhone());
  const spanish = (options.language ?? "").toLowerCase().startsWith("es");
  const slotLabel = spanish
    ? formatSlotLabelEs(new Date(chosen.startIso), LIVE_TIME_ZONE)
    : formatSlotLabel(new Date(chosen.startIso), LIVE_TIME_ZONE);
  const booking: Booking = {
    id: `bk-${crypto.randomUUID()}`,
    customerName,
    customerPhone: phone,
    issue,
    location,
    urgency,
    slotStartIso: chosen.startIso,
    slotLabel,
    summary: `${customerName} booked ${issue} at ${location} for ${slotLabel}.`,
    createdAt: new Date().toISOString(),
  };

  try {
    const saved = await saveBooking(conversationId, booking);
    await saveLead(
      conversationId,
      { name: customerName, issue, location, urgency, slotId: chosen.id },
      "booked",
    );
    const alerted = await notifyOwnerOfBooking(business, saved);
    return {
      ...bookedResult(saved, options.language, { alreadyBooked: false, booked: true }),
      ownerAlertSent: alerted,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "slot_taken") {
      return {
        ok: false,
        error: "slot_taken",
        slots: (await listOpenTimes()).slots,
      };
    }
    throw error;
  }
}

export async function updateBookingNote(options: {
  phone: string;
  notes: string;
  language?: string;
}): Promise<VoiceToolResult> {
  const phone = options.phone.trim();
  if (!isUsablePhone(phone)) return { ok: false, error: "caller_phone_missing" };
  const notes = clip(options.notes, 80);
  if (!notes) return { ok: false, error: "missing_details", needed: ["notes"] };
  const latest = await getLatestConversationByPhone(phone);
  const existing = latest ? await getBookingByConversation(latest.id) : null;
  if (!latest || !existing || latest.status !== "booked") {
    return missingBookingResult();
  }
  const saved = await saveNotes(latest.id, existing, notes, undefined, phone, options.language);
  const changed = saved.issue !== existing.issue;
  const alerted = changed ? await notifyOwnerOfVoiceNote(saved, notes) : false;
  return {
    ...bookedResult(saved, options.language, { alreadyBooked: true }),
    noteSaved: changed || saved.issue.toLowerCase().includes(notes.toLowerCase()),
    ownerAlertSent: alerted,
  };
}

export async function rescheduleAppointment(options: {
  phone: string;
  slotStartIso: string;
  language?: string;
  notes?: string;
  callbackPhone?: string;
}): Promise<VoiceToolResult> {
  const phone = options.phone.trim();
  if (!isUsablePhone(phone)) {
    return { ok: false, error: "caller_phone_missing" };
  }
  const slotStartIso = options.slotStartIso.trim();
  if (!slotStartIso) {
    return { ok: false, error: "missing_details", needed: ["slot_start_iso"] };
  }

  const latest = await getLatestConversationByPhone(phone);
  const existing = latest ? await getBookingByConversation(latest.id) : null;
  if (!latest || !existing || latest.status !== "booked") {
    return missingBookingResult();
  }

  if (hourKey(existing.slotStartIso, LIVE_TIME_ZONE) === hourKey(slotStartIso, LIVE_TIME_ZONE)) {
    const noted = await saveNotes(latest.id, existing, options.notes, options.callbackPhone, phone, options.language);
    const note = clip(options.notes ?? "", 80);
    const alerted =
      note && noted.issue !== existing.issue ? await notifyOwnerOfVoiceChange(noted, noted.slotLabel, note) : false;
    return {
      ...bookedResult(noted, options.language, { alreadyBooked: true, rescheduled: false }),
      ownerAlertSent: alerted,
    };
  }

  const open = await openSlots();
  const chosen = open.find((slot) => hourKey(slot.startIso, LIVE_TIME_ZONE) === hourKey(slotStartIso, LIVE_TIME_ZONE));
  if (!chosen) {
    return {
      ok: false,
      error: "slot_unavailable",
      currentSlotLabel: existing.slotLabel,
      slots: (await listOpenTimes(slotDayStamp(slotStartIso))).slots,
    };
  }

  const spanish = (options.language ?? "").toLowerCase().startsWith("es");
  const slotLabel = spanish
    ? formatSlotLabelEs(new Date(chosen.startIso), LIVE_TIME_ZONE)
    : formatSlotLabel(new Date(chosen.startIso), LIVE_TIME_ZONE);
  const issue = withNotes(existing.issue, options.notes, options.callbackPhone, phone);
  const next: Booking = {
    ...existing,
    issue,
    slotStartIso: chosen.startIso,
    slotLabel,
    summary: `${existing.customerName} booked ${issue} at ${existing.location} for ${slotLabel}.`,
  };

  try {
    const saved = await updateBooking(latest.id, next);
    await saveLead(
      latest.id,
      {
        name: saved.customerName,
        issue: saved.issue,
        location: saved.location,
        urgency: saved.urgency,
        slotId: chosen.id,
      },
      "booked",
    );
    const alerted = await notifyOwnerOfVoiceChange(saved, existing.slotLabel, clip(options.notes ?? "", 80));
    return {
      ...bookedResult(saved, options.language, { alreadyBooked: false, rescheduled: true }),
      previousSlotLabel: existing.slotLabel,
      ownerAlertSent: alerted,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "slot_taken") {
      return {
        ok: false,
        error: "slot_taken",
        currentSlotLabel: existing.slotLabel,
        slots: (await listOpenTimes(slotDayStamp(slotStartIso))).slots,
      };
    }
    throw error;
  }
}

async function saveNotes(
  conversationId: string,
  existing: Booking,
  notes: string | undefined,
  callbackPhone: string | undefined,
  callerPhone: string,
  language?: string,
): Promise<Booking> {
  const issue = withNotes(existing.issue, notes, callbackPhone, callerPhone);
  if (issue === existing.issue) return existing;
  const saved = await updateBooking(conversationId, {
    ...existing,
    issue,
    summary: `${existing.customerName} booked ${issue} at ${existing.location} for ${existing.slotLabel}.`,
  });
  return {
    ...saved,
    slotLabel: (language ?? "").toLowerCase().startsWith("es")
      ? formatSlotLabelEs(new Date(saved.slotStartIso), LIVE_TIME_ZONE)
      : saved.slotLabel,
  };
}

function bookedResult(
  booking: Booking,
  language: string | undefined,
  flags: { alreadyBooked: boolean; booked?: boolean; rescheduled?: boolean },
): VoiceToolResult {
  return {
    ok: true,
    alreadyBooked: flags.alreadyBooked,
    booked: flags.booked ?? false,
    rescheduled: flags.rescheduled ?? false,
    slotLabel: booking.slotLabel,
    slotLabelEs: formatSlotLabelEs(new Date(booking.slotStartIso), LIVE_TIME_ZONE),
    slotStartIso: booking.slotStartIso,
    customerName: booking.customerName,
    issue: booking.issue,
    location: booking.location,
    language: language ?? "",
  };
}

function withNotes(issue: string, notes: string | undefined, callbackPhone: string | undefined, callerPhone: string): string {
  const parts = [clip(issue, 160)];
  const note = clip(notes ?? "", 80);
  if (note && !parts[0].toLowerCase().includes(note.toLowerCase())) parts.push(note);
  const callback = toE164(callbackPhone ?? "");
  if (callback && callback !== callerPhone && isUsablePhone(callback)) {
    parts.push(`Callback ${callback}`);
  }
  return clip(parts.filter(Boolean).join(". "), 160);
}

function businessPhone(): string {
  return process.env.TWILIO_PHONE_NUMBER?.trim() ?? "";
}

function spokenUrgency(value: string): string {
  const urgency = clip(value, 40);
  if (!urgency || /^(not specified|unspecified|unknown|n\/a|none)$/i.test(urgency)) return "";
  return urgency;
}

function clip(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}
