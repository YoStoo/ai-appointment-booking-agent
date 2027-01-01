import { after } from "next/server";
import { continueConversation } from "@/lib/assistant";
import { twilioConfigured } from "@/lib/config";
import { DAILY_MESSAGES_PER_PHONE, LIVE_TIME_ZONE } from "@/lib/live-copy";
import {
  addMessage,
  allowPhoneTraffic,
  claimHandoff,
  deleteBooking,
  getBookingByConversation,
  getHistory,
  getLatestConversationByPhone,
  getLiveBusiness,
  inboundCountSinceBookingProgress,
  isHandedOffToday,
  lastOutboundBody,
  listBookedSlotStarts,
  markMessageProcessed,
  phoneTrafficToday,
  saveBooking,
  saveLead,
  unmarkMessageProcessed,
  updateBooking,
  upsertConversation,
} from "@/lib/live-store";
import {
  isAutomatedTestPhone,
  notifyOwnerAlert,
  notifyOwnerOfBooking,
  notifyOwnerOfCancel,
  notifyOwnerOfChange,
  notifyOwnerOfHandoff,
} from "@/lib/owner-notify";
import { replyLanguage } from "@/lib/language";
import { isHelpKeyword, isOptInKeyword, isOptOutKeyword, isUsablePhone } from "@/lib/phone";
import { readTwilioForm, sendSms, twiml } from "@/lib/twilio";
import type { Booking, BusinessProfile, Lead } from "@/lib/types";

export const dynamic = "force-dynamic";

const STALL_AFTER_BOOKING = 15;

export async function POST(request: Request) {
  if (!twilioConfigured()) return new Response("Twilio is not configured.", { status: 503 });
  const params = await readTwilioForm(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const from = params.From ?? "";
  const body = (params.Body ?? "").trim().slice(0, 400);
  const messageSid = params.MessageSid ?? params.SmsSid ?? "";
  if (!isUsablePhone(from) || !body) return twiml("");
  if (isOptOutKeyword(body) || isHelpKeyword(body) || isOptInKeyword(body)) return twiml("");

  try {
    if (messageSid && !(await markMessageProcessed(messageSid))) return twiml("");
    if (await isHandedOffToday(from)) return twiml("");

    const business = await getLiveBusiness();
    const latest = await getLatestConversationByPhone(from);
    const existingBooking = latest ? await getBookingByConversation(latest.id) : null;
    const conversationId =
      latest && (latest.status === "open" || latest.status === "booked" || existingBooking)
        ? latest.id
        : await upsertConversation(from, params.To ?? "");

    const inboundAllowed = await allowPhoneTraffic(from, "inbound");
    const history = await getHistory(conversationId);
    await addMessage(conversationId, "inbound", body);

    const stalled =
      Boolean(existingBooking) && (await inboundCountSinceBookingProgress(conversationId)) >= STALL_AFTER_BOOKING;
    const progressAttempt =
      Boolean(existingBooking) &&
      (/\b(cancel|cancellation|call it off|call off)\b/i.test(body) || /^(?:option\s*)?[1-3](?:[.)])?$/i.test(body));
    if (!inboundAllowed || (stalled && !progressAttempt)) {
      await handOff(business, conversationId, from, latest?.lead ?? {}, existingBooking, stalled ? "stall" : "cap");
      return twiml("");
    }

    const result = await continueConversation({
      business,
      lead: latest?.lead ?? {},
      history,
      customerText: body,
      customerPhone: from,
      timeZone: LIVE_TIME_ZONE,
      occupiedStarts: await listBookedSlotStarts(),
      timeoutMs: 8000,
      booking: existingBooking,
    });

    let reply = result.reply;
    let booking = existingBooking;
    let status = existingBooking ? "booked" : "open";
    let ownerFollowUp: (() => Promise<boolean>) | null = null;

    if (result.action === "cancel" && existingBooking) {
      await deleteBooking(conversationId);
      booking = null;
      status = "open";
      ownerFollowUp = () => notifyOwnerOfCancel(existingBooking);
    } else if ((result.action === "reschedule" || result.action === "update") && existingBooking && result.booking) {
      try {
        booking = await updateBooking(conversationId, result.booking);
        status = "booked";
        if (result.action === "reschedule" && booking.slotStartIso !== existingBooking.slotStartIso) {
          ownerFollowUp = () => notifyOwnerOfChange(booking as Booking, result.previousSlotLabel ?? existingBooking.slotLabel);
        }
      } catch (error) {
        if (error instanceof Error && error.message === "slot_taken") {
          reply =
            replyLanguage(history, body) === "es"
              ? "Ese horario se acaba de ocupar. Responda con otro horario abierto y lo cambio."
              : "That time was just taken. Reply with another open time and I'll move it.";
          booking = existingBooking;
        } else {
          throw error;
        }
      }
    } else if (result.action === "book" && result.booking && !existingBooking) {
      try {
        booking = await saveBooking(conversationId, result.booking);
        reply = result.reply || bookedReply(booking, replyLanguage(history, body) === "es");
        status = "booked";
        ownerFollowUp = () => notifyOwnerOfBooking(business, booking as Booking);
      } catch (error) {
        if (error instanceof Error && error.message === "slot_taken") {
          reply =
            replyLanguage(history, body) === "es"
              ? "Ese horario se acaba de ocupar. Responda con otro horario abierto y lo reservo."
              : "That time was just taken. Reply with another open time and I'll book it.";
          result.lead = { ...result.lead, slotId: undefined };
          booking = null;
          status = "open";
        } else {
          throw error;
        }
      }
    }

    reply = distinctReply(reply, await lastOutboundBody(conversationId), booking, body, replyLanguage(history, body) === "es");
    if (result.action !== "book" && result.ownerNotification?.text) {
      const alert = result.ownerNotification.text;
      ownerFollowUp = () => notifyOwnerAlert(alert, sendSms, from);
    }
    await addMessage(conversationId, "outbound", reply);
    await saveLead(conversationId, result.lead, status);
    const sent = await replyToCustomer(from, reply);
    if (!sent && (await phoneTrafficToday(from)) >= DAILY_MESSAGES_PER_PHONE) {
      await handOff(business, conversationId, from, result.lead, booking, "cap");
      return twiml("");
    }
    if (ownerFollowUp && !isAutomatedTestPhone(from)) {
      const notify = ownerFollowUp;
      after(() => {
        void notify();
      });
    }
  } catch (error) {
    if (messageSid) await unmarkMessageProcessed(messageSid).catch(() => undefined);
    console.error("sms webhook failed", error instanceof Error ? error.message : "unknown");
  }

  return twiml("");
}

function bookedReply(booking: Booking, spanish: boolean): string {
  return spanish
    ? `Quedó agendado para ${booking.slotLabel}. Si necesita cambiar la visita, responda con los nuevos detalles.`
    : `You're booked for ${booking.slotLabel}. If you need to change the visit, reply with the new details.`;
}

function distinctReply(
  reply: string,
  previous: string,
  booking: Booking | null,
  customerText: string,
  spanish: boolean,
): string {
  if (!previous || reply.trim() !== previous.trim()) return reply;
  if (/\b(thank you|thanks|gracias)\b/i.test(customerText) && booking) {
    return spanish ? "Con gusto. ¿En qué más le ayudo?" : "Glad to help. What else can I help with?";
  }
  if (booking) return spanish ? "Entendido. ¿En qué más le ayudo?" : "Got it. What else can I help with?";
  return spanish ? "Entendido. ¿Qué más debo saber del trabajo?" : "Got it. What else should I know about the job?";
}

async function handOff(
  business: BusinessProfile,
  conversationId: string,
  phone: string,
  lead: Lead,
  booking: Booking | null,
  reason: "cap" | "stall",
): Promise<void> {
  if (!(await claimHandoff(phone, reason))) return;
  const spanish = replyLanguage([], lead.issue ?? "") === "es";
  const reply = spanish
    ? `Voy a pedir que la oficina de ${business.name} le llame para terminar de resolverlo. Hablamos pronto.`
    : `I'll have the ${business.name} office give you a call to sort out the rest. Talk soon!`;
  const previous = await lastOutboundBody(conversationId);
  const outbound = previous.trim() === reply.trim() ? `${reply} The office will follow up.` : reply;
  await addMessage(conversationId, "outbound", outbound);
  try {
    await sendSms(phone, outbound);
  } catch (error) {
    console.error("handoff reply failed", error instanceof Error ? error.message : "unknown");
  }
  const name = booking?.customerName || lead.name || "Caller";
  const summary =
    reason === "stall"
      ? `Booked visit follow-up stalled after ${STALL_AFTER_BOOKING} texts.`
      : "Daily text limit reached.";
  if (!isAutomatedTestPhone(phone)) {
    after(() => {
      void notifyOwnerOfHandoff(name, phone, summary);
    });
  }
}

async function replyToCustomer(to: string, body: string): Promise<boolean> {
  if (!(await allowPhoneTraffic(to, "outbound"))) return false;
  try {
    await sendSms(to, body);
    return true;
  } catch (error) {
    console.error("customer reply failed", error instanceof Error ? error.message : "unknown");
    return false;
  }
}
