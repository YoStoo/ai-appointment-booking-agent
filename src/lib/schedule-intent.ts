import { zonedParts } from "./slots";
import type { ChatTurn, Slot } from "./types";

const WEEKDAYS: { index: number; pattern: RegExp }[] = [
  { index: 0, pattern: /\b(sunday|domingo)\b/i },
  { index: 1, pattern: /\b(monday|lunes)\b/i },
  { index: 2, pattern: /\b(tuesday|martes)\b/i },
  { index: 3, pattern: /\b(wednesday|miercoles|miércoles)\b/i },
  { index: 4, pattern: /\b(thursday|jueves)\b/i },
  { index: 5, pattern: /\b(friday|viernes)\b/i },
  { index: 6, pattern: /\b(saturday|sabado|sábado)\b/i },
];

export type DayRequest = {
  weekday: number | null;
  dayOffset: number | null;
  window: "morning" | "afternoon" | null;
  hour: number | null;
  minute: number;
  nextOccurrence: boolean;
  raw: string;
};

export function rejectsOfferedTimes(text: string): boolean {
  const value = text.trim().toLowerCase();
  return (
    /\bnone of (those|these|them)\b/.test(value) ||
    /\bnone work\b/.test(value) ||
    /\bno times? work\b/.test(value) ||
    /\b(those|these) (times|hours) (don't|do not|dont) work\b/.test(value) ||
    /\b(tomorrow|today) (doesn't|does not|dont|don't) work\b/.test(value) ||
    /\b(can't|cannot|cant) do (tomorrow|today)\b/.test(value) ||
    /\bbusy (tomorrow|today)\b/.test(value) ||
    /\bningun[oa]s?\b/.test(value) ||
    /\bno me (sirve|sirven|funciona|funcionan)\b/.test(value) ||
    /\bmañana no puedo\b/.test(value) ||
    /\bmanana no puedo\b/.test(value)
  );
}

const MONTHS: { month: number; pattern: RegExp }[] = [
  { month: 1, pattern: /\b(january|jan|enero)\b/i },
  { month: 2, pattern: /\b(february|feb|febrero)\b/i },
  { month: 3, pattern: /\b(march|mar|marzo)\b/i },
  { month: 4, pattern: /\b(april|apr|abril)\b/i },
  { month: 5, pattern: /\b(may|mayo)\b/i },
  { month: 6, pattern: /\b(june|jun|junio)\b/i },
  { month: 7, pattern: /\b(july|jul|julio)\b/i },
  { month: 8, pattern: /\b(august|aug|agosto)\b/i },
  { month: 9, pattern: /\b(september|sept|sep|septiembre)\b/i },
  { month: 10, pattern: /\b(october|oct|octubre)\b/i },
  { month: 11, pattern: /\b(november|nov|noviembre)\b/i },
  { month: 12, pattern: /\b(december|dec|diciembre)\b/i },
];

export function asksAboutNextWeek(text: string): boolean {
  return /\b(sometime next week|next week|la semana que viene|la próxima semana|la proxima semana)\b/i.test(text);
}

export function asksForOtherDays(text: string): boolean {
  return /\b(any other days?|other days?|another day|different days?|otros d[ií]as|otro d[ií]a)\b/i.test(text);
}

export function requestedMonth(text: string): number | null {
  return MONTHS.find((month) => month.pattern.test(text))?.month ?? null;
}

export function wantsExpandedSchedule(text: string): boolean {
  return (
    asksAboutNextWeek(text) ||
    asksForOtherDays(text) ||
    requestedMonth(text) !== null ||
    /\b(what do you (got|have)|what'?s open|whats open|availability|available times)\b/i.test(text)
  );
}

export function slotInMonth(slot: Slot, month: number, timeZone: string): boolean {
  return zonedParts(new Date(slot.startIso), timeZone).month === month;
}

export function slotInNextWeek(slot: Slot, timeZone: string, now = new Date()): boolean {
  const today = zonedParts(now, timeZone);
  const daysUntilNextMonday = today.weekday === 0 ? 1 : 8 - today.weekday;
  const start = zonedParts(new Date(now.getTime() + daysUntilNextMonday * 24 * 60 * 60 * 1000), timeZone);
  const end = zonedParts(new Date(now.getTime() + (daysUntilNextMonday + 7) * 24 * 60 * 60 * 1000), timeZone);
  const parts = zonedParts(new Date(slot.startIso), timeZone);
  const key = parts.year * 10000 + parts.month * 100 + parts.day;
  const startKey = start.year * 10000 + start.month * 100 + start.day;
  const endKey = end.year * 10000 + end.month * 100 + end.day;
  return key >= startKey && key < endKey;
}

export function asksWhenBooked(text: string): boolean {
  return /\b(when is|what time|qué hora|que hora|cuándo|cuando es|what day)\b/i.test(text) &&
    /\b(appointment|visit|booked|cita|visita|agend)/i.test(text);
}

export function asksIfBot(text: string): boolean {
  return /\b(are you (a )?(bot|robot|real|human|person)|real person|automated)\b/i.test(text) ||
    /\b(eres|es usted)\b.{0,24}\b(persona|robot|bot|real)\b/i.test(text) ||
    /\bno eres una persona\b/i.test(text);
}

export function isActiveEmergency(text: string): boolean {
  const value = text.toLowerCase();
  return (
    /\b(flood|flooding|flooded|burst pipe|pipe burst|gas smell|smell(s|ing)? gas|sparks?|sparking|electrical hazard|ceiling caving|caving in)\b/.test(value) ||
    /\b(a lot of water|lots of water|water pouring|pouring (in|through)|coming through|gushing)\b/.test(value) ||
    /\b(mucha agua|inundaci[oó]n|inundando|olor a gas|huele a gas|chispas?|rompi[oó] una tuber[ií]a)\b/.test(value) ||
    /\b(saliendo|metiendo|entrando|cayendo)\s+agua\b/.test(value) ||
    /\bagua por el techo\b/.test(value) ||
    /\bgoteando mucho\b/.test(value) ||
    /\bayuda urgente\b/.test(value) ||
    (/\b(emergency|emergencia|urgente|urgent)\b/.test(value) && /\b(water|agua|leak|gotera|gas|fire|fuego|chispas?|sparks?)\b/.test(value))
  );
}

export function mentionsEmergencyCallback(reply: string): boolean {
  return /5 minutes|5 minutos/i.test(reply) && /office|oficina|call|llam/i.test(reply);
}

export function parseDayRequest(text: string): DayRequest | null {
  const weekday = WEEKDAYS.find((day) => day.pattern.test(text))?.index ?? null;
  const nextOccurrence = weekday !== null && /\b(next|pr[oó]ximo|proxima|próxima|siguiente)\b/i.test(text);
  const dayOffset = /\btomorrow|mañana|manana\b/i.test(text) ? 1 : /\btoday|hoy\b/i.test(text) ? 0 : null;
  const window = /\b(morning|mañana temprano|en la mañana|por la mañana)\b/i.test(text)
    ? "morning"
    : /\b(afternoon|evening|tarde|noche)\b/i.test(text)
      ? "afternoon"
      : null;
  const clock = parseClock(text);
  if (weekday === null && dayOffset === null && !clock && !window) return null;
  if (weekday === null && dayOffset === null && clock && !/\b(at|a las|@)\b/i.test(text) && !/\b\d{1,2}\s*(am|pm)\b/i.test(text)) {
    return null;
  }
  return {
    weekday,
    dayOffset,
    window,
    hour: clock?.hour ?? null,
    minute: clock?.minute ?? 0,
    nextOccurrence,
    raw: text.trim(),
  };
}

export function slotMatchesDay(slot: Slot, request: DayRequest, timeZone: string, now = new Date()): boolean {
  const parts = zonedParts(new Date(slot.startIso), timeZone);
  if (request.dayOffset !== null) {
    const target = zonedParts(new Date(now.getTime() + request.dayOffset * 24 * 60 * 60 * 1000), timeZone);
    if (parts.year !== target.year || parts.month !== target.month || parts.day !== target.day) return false;
  } else if (request.weekday !== null && parts.weekday !== request.weekday) {
    return false;
  }
  if (request.nextOccurrence && request.weekday !== null) {
    const today = zonedParts(now, timeZone);
    const daysAhead = (request.weekday - today.weekday + 7) % 7 || 7;
    const target = zonedParts(new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000), timeZone);
    if (parts.year !== target.year || parts.month !== target.month || parts.day !== target.day) return false;
  }
  if (request.window === "morning" && parts.hour >= 12) return false;
  if (request.window === "afternoon" && parts.hour < 12) return false;
  return true;
}

export function findExactSlot(slots: Slot[], request: DayRequest, timeZone: string, now = new Date()): Slot | null {
  if (request.hour === null) return null;
  return (
    slots.find((slot) => {
      if (!slotMatchesDay(slot, request, timeZone, now)) return false;
      const parts = zonedParts(new Date(slot.startIso), timeZone);
      return parts.hour === request.hour && parts.minute === request.minute;
    }) ?? null
  );
}

export function spreadAcrossDays(slots: Slot[], timeZone: string, excludeIds: string[] = [], count = 3): Slot[] {
  const excluded = new Set(excludeIds);
  const excludedDays = new Set(
    slots
      .filter((slot) => excluded.has(slot.id))
      .map((slot) => {
        const parts = zonedParts(new Date(slot.startIso), timeZone);
        return `${parts.year}-${parts.month}-${parts.day}`;
      }),
  );
  const picked: Slot[] = [];
  const seenDays = new Set<string>(excludedDays);
  for (const slot of slots) {
    if (excluded.has(slot.id)) continue;
    const parts = zonedParts(new Date(slot.startIso), timeZone);
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    if (seenDays.has(day)) continue;
    seenDays.add(day);
    picked.push(slot);
    if (picked.length >= count) break;
  }
  if (picked.length >= count) return picked;
  for (const slot of slots) {
    if (excluded.has(slot.id) || picked.some((item) => item.id === slot.id)) continue;
    picked.push(slot);
    if (picked.length >= count) break;
  }
  return picked;
}

export function lastOfferedIds(history: ChatTurn[], slots: Slot[], leadIds?: string[]): string[] {
  if (leadIds?.length) return leadIds;
  const lastAssistant = [...history].reverse().find((turn) => turn.role === "assistant")?.text ?? "";
  return slots.filter((slot) => lastAssistant.toLowerCase().includes(slot.label.toLowerCase())).map((slot) => slot.id);
}

function parseClock(text: string): { hour: number; minute: number } | null {
  const spoken = text.toLowerCase().match(/\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/);
  if (spoken) {
    let hour = Number(spoken[1]);
    const minute = Number(spoken[2] ?? "0");
    const pm = spoken[3].startsWith("p");
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
    return { hour, minute };
  }
  const bare = text.toLowerCase().match(/\b(?:at|a las|around|cerca de las|@)\s*(\d{1,2})(?::([0-5]\d))?\b/);
  if (!bare) return null;
  let hour = Number(bare[1]);
  const minute = Number(bare[2] ?? "0");
  if (hour >= 1 && hour <= 7) hour += 12;
  return { hour, minute };
}
