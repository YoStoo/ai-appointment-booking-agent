import type { BusinessProfile, Slot, WeekSchedule } from "./types";

const DAY_KEYS: (keyof WeekSchedule)[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function generateSlots(
  business: BusinessProfile,
  timeZone: string,
  now = new Date(),
  count = 6,
  occupiedStarts: string[] = [],
): Slot[] {
  const zone = isValidTimeZone(timeZone) ? timeZone : "America/Chicago";
  const occupied = new Set(occupiedStarts.map((value) => hourKey(value, zone)));
  const slots: Slot[] = [];

  for (let dayOffset = 0; dayOffset < 14 && slots.length < count; dayOffset += 1) {
    const day = addDays(now, dayOffset);
    const parts = zonedParts(day, zone);
    const hours = business.schedule[DAY_KEYS[parts.weekday]];
    if (!hours) continue;

    for (let hour = hours.start; hour < hours.end && slots.length < count; hour += 1) {
      const start = zonedDate(parts.year, parts.month, parts.day, hour, 0, zone);
      if (start.getTime() <= now.getTime() + 45 * 60 * 1000) continue;
      if (occupied.has(hourKey(start.toISOString(), zone))) continue;
      slots.push({
        id: `slot-${slots.length + 1}`,
        label: formatSlotLabel(start, zone, now),
        startIso: start.toISOString(),
      });
    }
  }

  return slots;
}

export function hourKey(iso: string, timeZone: string): string {
  const parts = zonedParts(new Date(iso), isValidTimeZone(timeZone) ? timeZone : "America/Chicago");
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}`;
}

export function resolveTimeZone(timeZone: string): string {
  return isValidTimeZone(timeZone) ? timeZone : "America/Chicago";
}

export function formatSlotLabel(date: Date, timeZone: string, now = new Date()): string {
  const slotDay = zonedParts(date, timeZone);
  const today = zonedParts(now, timeZone);
  const tomorrow = zonedParts(addDays(now, 1), timeZone);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(date);
  if (sameDay(slotDay, today)) return `Today, ${dateLabel}, ${time}`;
  if (sameDay(slotDay, tomorrow)) return `Tomorrow, ${dateLabel}, ${time}`;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(date);
  return `${weekday}, ${dateLabel}, ${time}`;
}

const SPANISH_WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const SPANISH_MONTHS = ["", "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export function formatSlotLabelEs(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${SPANISH_WEEKDAYS[parts.weekday]}, ${parts.day} de ${SPANISH_MONTHS[parts.month]} a las ${time}`;
}

function sameDay(
  a: { year: number; month: number; day: number },
  b: { year: number; month: number; day: number },
): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    weekday: weekdayMap[read("weekday")] ?? 0,
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day")),
    hour: Number(read("hour")),
    minute: Number(read("minute")),
  };
}

export function zonedDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const parts = zonedParts(new Date(utcGuess), timeZone);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0);
  const offset = asUtc - utcGuess;
  return new Date(utcGuess - offset);
}
