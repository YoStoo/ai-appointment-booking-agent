import { LIVE_TIME_ZONE } from "./live-copy";
import { addDays, hourKey, zonedParts } from "./slots";

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  miércoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  sábado: 6,
};

const HOUR_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
};

export type VoiceTurn = { role: "caller" | "assistant"; text: string };

export function resolveRequestedDay(day: string, now = new Date(), timeZone = LIVE_TIME_ZONE): string | null {
  const value = day.trim().toLowerCase();
  if (!value) return null;
  const today = zonedParts(now, timeZone);
  if (value === "today" || value === "hoy") return dayStamp(today);
  if (value === "tomorrow" || value === "mañana" || value === "manana") {
    return dayStamp(zonedParts(addDays(now, 1), timeZone));
  }
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const weekday = WEEKDAYS[value.replace(/[^a-záéíóúñ]/g, "")];
  if (weekday !== undefined) {
    for (let offset = 0; offset < 7; offset += 1) {
      const parts = zonedParts(addDays(now, offset), timeZone);
      if (parts.weekday === weekday) return dayStamp(parts);
    }
  }
  const monthDay = value.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})\b/);
  if (monthDay) {
    const month = monthNumber(monthDay[1]);
    const dayNumber = Number(monthDay[2]);
    if (month && dayNumber >= 1 && dayNumber <= 31) {
      const year = month < today.month ? today.year + 1 : today.year;
      return `${year}-${pad(month)}-${pad(dayNumber)}`;
    }
  }
  return null;
}

export function resolveRequestedHour(time: string): number | null {
  const value = time.trim().toLowerCase().replace(/\./g, "");
  if (!value) return null;
  const clock = value.match(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm|a m|p m)?\b/);
  if (clock) {
    let hour = Number(clock[1]);
    const meridiem = (clock[3] ?? "").replace(/\s/g, "");
    if (meridiem === "pm" && hour < 12) hour += 12;
    if (meridiem === "am" && hour === 12) hour = 0;
    if (!meridiem) {
      const shop = shopHour(hour);
      if (shop !== null) return shop;
    }
    if (hour >= 0 && hour <= 23) return hour;
  }
  for (const [word, hour] of Object.entries(HOUR_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(value)) {
      const afternoon = /\b(pm|afternoon|evening|tarde|noche)\b/.test(value) || hour <= 7;
      return afternoon && hour < 12 ? hour + 12 : hour;
    }
  }
  return null;
}

export function slotDayStamp(slotStartIso: string, timeZone = LIVE_TIME_ZONE): string {
  return dayStamp(zonedParts(new Date(slotStartIso), timeZone));
}

export function slotHour(slotStartIso: string, timeZone = LIVE_TIME_ZONE): number {
  return zonedParts(new Date(slotStartIso), timeZone).hour;
}

export function hoursMentioned(text: string): number[] {
  const found = new Set<number>();
  const value = text.toLowerCase();
  const clock = /\b(\d{1,2})(?::[0-5]\d)?\s*(am|pm|a\.m\.|p\.m\.)\b/g;
  for (const match of value.matchAll(clock)) {
    let hour = Number(match[1]);
    const meridiem = match[2].replace(/\./g, "");
    if (meridiem.startsWith("p") && hour < 12) hour += 12;
    if (meridiem.startsWith("a") && hour === 12) hour = 0;
    found.add(hour);
  }
  const bare = /\b(?:at|to|for)\s+(\d{1,2})(?::[0-5]\d)?\b/g;
  for (const match of value.matchAll(bare)) {
    const hour = shopHour(Number(match[1]));
    if (hour !== null) found.add(hour);
  }
  for (const [word, hour] of Object.entries(HOUR_WORDS)) {
    const spoken = new RegExp(`\\b${word}\\s*(am|pm|a\\.m\\.|p\\.m\\.|o'?clock|in the afternoon|in the morning)\\b`);
    if (!spoken.test(value)) continue;
    const afternoon = new RegExp(`\\b${word}\\s*(pm|p\\.m\\.|in the afternoon)\\b`).test(value) || hour <= 7;
    found.add(afternoon && hour < 12 ? hour + 12 : hour);
  }
  return [...found];
}

export function callerAskedToChangeBooking(text: string): boolean {
  const value = text.toLowerCase();
  if (/\b(reschedule|re-schedule|reagendar|reagenda)\b/.test(value)) return true;
  if (/\b(move|moving|mover|mueve)\b/.test(value) && /\b(appointment|booking|visit|cita|it|time|hora)\b/.test(value)) {
    return true;
  }
  if (/\b(change|cambiar|cambia)\b/.test(value) && /\b(appointment|booking|visit|cita|time|hora)\b/.test(value)) {
    return true;
  }
  return /\b(different|another|otro|otra)\s+(time|day|hora|d[ií]a)\b/.test(value) && /\b(appointment|booking|cita|visit)\b/.test(value);
}

export function callerAcceptedSlot(turns: VoiceTurn[], slotStartIso: string, timeZone = LIVE_TIME_ZONE): boolean {
  const hour = slotHour(slotStartIso, timeZone);
  let accepted: number | null = null;
  let offered: number | null = null;
  for (const turn of turns) {
    const hours = hoursMentioned(turn.text);
    if (turn.role === "assistant") {
      offered = hours.length === 1 ? hours[0] : offered;
      continue;
    }
    if (isQuestion(turn.text) && !explicitChoice(turn.text)) continue;
    if (hours.includes(hour) && (explicitChoice(turn.text) || hours.length === 1)) {
      accepted = hour;
      continue;
    }
    if (hours.length === 1) {
      accepted = hours[0];
      continue;
    }
    if (isAffirmativeTurn(turn.text) && offered === hour) accepted = hour;
  }
  return accepted === hour;
}

export function callbackQuestionAsked(assistantTranscript: string, lastFour: string): boolean {
  const text = assistantTranscript.toLowerCase();
  return text.includes(lastFour) && (text.includes("ending in") || text.includes("termina en") || text.includes("ends in"));
}

export function callerConfirmedCallback(callerTranscript: string): boolean {
  return /\b(yes|yeah|yep|yup|sure|correct|that's fine|that works|this number|sí|si|claro|correcto)\b/i.test(
    callerTranscript,
  );
}

export function assistantAskedCallbackQuestion(turns: VoiceTurn[], lastFour: string): boolean {
  let assistant = "";
  for (const turn of turns) {
    if (turn.role !== "assistant") continue;
    assistant = `${assistant} ${turn.text}`.trim();
    if (callbackQuestionAsked(assistant, lastFour) || callbackQuestionAsked(turn.text, lastFour)) return true;
  }
  return false;
}

export function callerSpeechAfterCallbackQuestion(turns: VoiceTurn[], lastFour: string): string {
  let assistant = "";
  let asked = false;
  const spoken: string[] = [];
  for (const turn of turns) {
    if (turn.role === "assistant") {
      assistant = `${assistant} ${turn.text}`.trim();
      if (callbackQuestionAsked(assistant, lastFour) || callbackQuestionAsked(turn.text, lastFour)) asked = true;
      continue;
    }
    if (asked) spoken.push(turn.text);
  }
  return spoken.join(" ");
}

export function callerAnsweredCallbackQuestion(turns: VoiceTurn[], lastFour: string): boolean {
  return callerConfirmedCallback(callerSpeechAfterCallbackQuestion(turns, lastFour));
}

export function assistantSaidGoodbye(text: string): boolean {
  return /\b(good\s*bye|goodbye|bye|take care|adi[oó]s|hasta luego)\b/i.test(text);
}

export function assistantClaimedBooking(text: string): boolean {
  return /\b(booking you|you're booked|you are booked|i booked|i've booked|appointment is booked|you're all set|queda agendad)\b/i.test(
    text,
  );
}

export function sameHour(leftIso: string, rightIso: string, timeZone = LIVE_TIME_ZONE): boolean {
  return hourKey(leftIso, timeZone) === hourKey(rightIso, timeZone);
}

function shopHour(hour: number): number | null {
  if (hour >= 8 && hour <= 11) return hour;
  if (hour === 12) return 12;
  if (hour >= 1 && hour <= 5) return hour + 12;
  if (hour >= 13 && hour <= 16) return hour;
  return null;
}

function explicitChoice(text: string): boolean {
  return /\b(book|works|take|fine|please|let's do|lets do|i'll take|ill take|that time|agendar|me sirve)\b/i.test(text);
}

function isQuestion(text: string): boolean {
  return /\?/.test(text) || /^(do you|is |are |can you|could you|what |when |hay |tiene )/i.test(text.trim());
}

function isAffirmativeTurn(text: string): boolean {
  return /\b(yes|yeah|yep|yup|sure|ok|okay|that works|sounds good|book it|please|go ahead|sí|si|claro|perfecto)\b/i.test(
    text,
  );
}

function dayStamp(parts: { year: number; month: number; day: number }): string {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function monthNumber(value: string): number {
  const key = value.slice(0, 3).toLowerCase();
  return ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(key) + 1;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}
