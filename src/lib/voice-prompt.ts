import type { BusinessProfile } from "./types";
import { LIVE_TIME_ZONE } from "./live-copy";
import { STREET_HINTS } from "./address-hints";

export function shopClock(now = new Date(), timeZone = LIVE_TIME_ZONE): {
  stamp: string;
  period: "morning" | "afternoon" | "evening";
  hour: number;
} {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  const period = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const stamp = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(now);
  return { stamp, period, hour };
}

const DIGIT_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export function spokenPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length === 10) return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
  return phone.trim() || "unknown";
}

export function spokenPhoneGroups(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (local.length !== 10) return spokenPhone(phone);
  const words = [...local].map((digit) => DIGIT_WORDS[Number(digit)] ?? digit);
  return `${words.slice(0, 3).join(" ")}, ${words.slice(3, 6).join(" ")}, ${words.slice(6).join(" ")}`;
}

export function spokenLastFour(phone: string): string {
  return `the number ending in ${phoneLastFour(phone)}`;
}

export function phoneLastFour(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-4) || "unknown";
}

export function callbackConfirmQuestion(phone: string, language = "en"): string {
  const lastFour = phoneLastFour(phone);
  if (language.toLowerCase().startsWith("es")) {
    return `¿El número desde el que llama, que termina en ${lastFour}, es el mejor para contactarle?`;
  }
  return `Is the number you're calling from, ending in ${lastFour}, the best one to reach you?`;
}

export function callerSaidGoodbye(transcript: string): boolean {
  return /\b(good\s*bye|goodbye|bye|bye-bye|that's all|that is all|that'?s it|i'?m done|hang up|adi[oó]s|hasta luego|chao|nos vemos)\b/i.test(
    transcript,
  );
}

export function receptionistInstructions(
  business: BusinessProfile,
  callerPhone: string,
  now = new Date(),
): string {
  const clock = shopClock(now);
  const lastFour = phoneLastFour(callerPhone);
  return [
    `You answer the phone for ${business.name}, a local ${business.tradeLabel.toLowerCase()} shop.`,
    "Keep each spoken turn short. Sound like a calm person at the front desk.",
    "Begin in English. If the caller uses Spanish, continue in Spanish until they switch back.",
    `Shop time is ${clock.stamp} (${LIVE_TIME_ZONE}), ${clock.period}. Greet for that time of day.`,
    "Collect the job, the street address or neighborhood, urgency, and the caller's name.",
    `Before booking, ask only this: "${callbackConfirmQuestion(callerPhone)}" Mention the last four digits (${lastFour}), not the full number, unless the caller asks.`,
    "Look up open times with the calendar tools. Do not invent a slot.",
    "Book or move a visit only after the caller clearly accepts that exact time.",
    "If they want to change a booking, look it up first. If nothing is found, say so and offer a new visit.",
    "Never quote a price, discount, or arrival promise.",
    `Services: ${business.services.join(", ")}. Hours: ${business.hoursLabel}.`,
    `Street names that may come up: ${STREET_HINTS.join(", ")}.`,
    "Stay on the line after a booking. End the call only after goodbye, spam, or a wrong number.",
    "If asked, say you are the shop's virtual receptionist.",
  ].join("\n");
}

export const VOICE_TOOLS = [
  {
    type: "function",
    name: "lookup_booking",
    description: "Find the saved visit for this caller. Use this before offering a change.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    type: "function",
    name: "list_open_times",
    description: "Return open appointment times. Optional day can be today, tomorrow, a weekday, or a date.",
    parameters: {
      type: "object",
      properties: { day: { type: "string" } },
    },
  },
  {
    type: "function",
    name: "check_appointment_time",
    description: "Check whether one requested day and time is open before saying it is taken.",
    parameters: {
      type: "object",
      properties: {
        day: { type: "string" },
        time: { type: "string" },
        slot_start_iso: { type: "string" },
      },
    },
  },
  {
    type: "function",
    name: "confirm_callback",
    description: "Save the callback number after the caller confirms the last four digits.",
    parameters: {
      type: "object",
      properties: {
        confirmed: { type: "boolean" },
        callback_phone: { type: "string" },
      },
      required: ["confirmed"],
    },
  },
  {
    type: "function",
    name: "book_appointment",
    description: "Save one open visit after the callback is confirmed and the caller accepted that time.",
    parameters: {
      type: "object",
      properties: {
        customer_name: { type: "string" },
        issue: { type: "string" },
        location: { type: "string" },
        urgency: { type: "string" },
        slot_start_iso: { type: "string" },
        day: { type: "string" },
        time: { type: "string" },
        language: { type: "string" },
        callback_phone: { type: "string" },
        notes: { type: "string" },
      },
      required: ["customer_name", "issue", "location", "urgency"],
    },
  },
  {
    type: "function",
    name: "reschedule_appointment",
    description: "Move the caller's saved visit to another open time they accepted.",
    parameters: {
      type: "object",
      properties: {
        slot_start_iso: { type: "string" },
        day: { type: "string" },
        time: { type: "string" },
        language: { type: "string" },
        notes: { type: "string" },
        callback_phone: { type: "string" },
      },
    },
  },
  {
    type: "function",
    name: "update_booking_note",
    description: "Add a short note to the caller's saved visit.",
    parameters: {
      type: "object",
      properties: {
        notes: { type: "string" },
        language: { type: "string" },
      },
      required: ["notes"],
    },
  },
  {
    type: "function",
    name: "end_call",
    description: "End the call after goodbye, spam, or a wrong number.",
    parameters: {
      type: "object",
      properties: { reason: { type: "string" } },
    },
  },
] as const;
