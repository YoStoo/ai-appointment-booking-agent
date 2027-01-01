import { addDays, hourKey, resolveTimeZone, zonedDate, zonedParts } from "./slots";
import type { Booking, BusinessProfile, TradeId } from "./types";

export type CalendarEvent = {
  id: string;
  title: string;
  detail: string;
  startIso: string;
  endIso: string;
  kind: "sample" | "booked";
};

export type WeekDay = {
  key: string;
  label: string;
  dateLabel: string;
  year: number;
  month: number;
  day: number;
  weekday: number;
};

const SAMPLE_JOBS: Record<TradeId, { weekday: number; hour: number; title: string; detail: string }[]> = {
  roofing: [
    { weekday: 1, hour: 8, title: "SAMPLE · Storm inspection", detail: "Example only · Oak Street" },
    { weekday: 2, hour: 13, title: "SAMPLE · Gutter estimate", detail: "Example only · Pine Ave" },
    { weekday: 3, hour: 9, title: "SAMPLE · Leak follow-up", detail: "Example only · Maple Drive" },
    { weekday: 4, hour: 8, title: "SAMPLE · Roof measure", detail: "Example only · Harbor Rd" },
    { weekday: 5, hour: 14, title: "SAMPLE · Warranty check", detail: "Example only · Cedar Ln" },
  ],
  plumbing: [
    { weekday: 1, hour: 7, title: "SAMPLE · Water heater", detail: "Example only · Oak Street" },
    { weekday: 2, hour: 11, title: "SAMPLE · Drain cleanout", detail: "Example only · Pine Ave" },
    { weekday: 3, hour: 8, title: "SAMPLE · Fixture install", detail: "Example only · Maple Drive" },
    { weekday: 4, hour: 15, title: "SAMPLE · Leak check", detail: "Example only · Harbor Rd" },
    { weekday: 5, hour: 9, title: "SAMPLE · Valve replace", detail: "Example only · Cedar Ln" },
  ],
  hvac: [
    { weekday: 1, hour: 8, title: "SAMPLE · Furnace tune-up", detail: "Example only · Oak Street" },
    { weekday: 2, hour: 12, title: "SAMPLE · No-cool call", detail: "Example only · Pine Ave" },
    { weekday: 3, hour: 7, title: "SAMPLE · Filter visit", detail: "Example only · Maple Drive" },
    { weekday: 4, hour: 16, title: "SAMPLE · Thermostat", detail: "Example only · Harbor Rd" },
    { weekday: 5, hour: 10, title: "SAMPLE · AC inspect", detail: "Example only · Cedar Ln" },
  ],
  electrical: [
    { weekday: 1, hour: 9, title: "SAMPLE · Panel check", detail: "Example only · Oak Street" },
    { weekday: 2, hour: 8, title: "SAMPLE · Outlet repair", detail: "Example only · Pine Ave" },
    { weekday: 3, hour: 13, title: "SAMPLE · Lighting visit", detail: "Example only · Maple Drive" },
    { weekday: 4, hour: 10, title: "SAMPLE · EV charger", detail: "Example only · Harbor Rd" },
    { weekday: 5, hour: 15, title: "SAMPLE · Power issue", detail: "Example only · Cedar Ln" },
  ],
};

export function weekDays(timeZone: string, now = new Date()): WeekDay[] {
  const zone = resolveTimeZone(timeZone);
  const today = zonedParts(now, zone);
  const mondayOffset = today.weekday === 0 ? -6 : 1 - today.weekday;
  const monday = addDays(now, mondayOffset);

  return Array.from({ length: 7 }, (_, index) => {
    const date = addDays(monday, index);
    const parts = zonedParts(date, zone);
    return {
      key: `${parts.year}-${parts.month}-${parts.day}`,
      label: new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }).format(date),
      dateLabel: new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }).format(date),
      year: parts.year,
      month: parts.month,
      day: parts.day,
      weekday: parts.weekday,
    };
  });
}

export function sampleEvents(
  business: BusinessProfile,
  timeZone: string,
  now = new Date(),
): CalendarEvent[] {
  const zone = resolveTimeZone(timeZone);
  const days = weekDays(zone, now);
  return SAMPLE_JOBS[business.trade].flatMap((job) => {
    const day = days.find((item) => item.weekday === job.weekday);
    if (!day) return [];
    const hours = business.schedule[(["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const)[job.weekday]];
    if (!hours || job.hour < hours.start || job.hour >= hours.end) return [];
    const start = zonedDate(day.year, day.month, day.day, job.hour, 0, zone);
    const end = zonedDate(day.year, day.month, day.day, job.hour + 1, 0, zone);
    return [
      {
        id: `sample-${business.trade}-${job.weekday}-${job.hour}`,
        title: job.title,
        detail: job.detail,
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        kind: "sample" as const,
      },
    ];
  });
}

export function sampleOccupiedStarts(
  business: BusinessProfile,
  timeZone: string,
  now = new Date(),
): string[] {
  const nextWeek = addDays(now, 7);
  return [...sampleEvents(business, timeZone, now), ...sampleEvents(business, timeZone, nextWeek)].map(
    (event) => event.startIso,
  );
}

export function bookingEvent(booking: Booking): CalendarEvent {
  const start = new Date(booking.slotStartIso);
  return {
    id: booking.id,
    title: booking.customerName,
    detail: booking.issue,
    startIso: start.toISOString(),
    endIso: new Date(start.getTime() + 60 * 60 * 1000).toISOString(),
    kind: "booked",
  };
}

export function eventHourKey(event: CalendarEvent, timeZone: string): string {
  return hourKey(event.startIso, timeZone);
}

export const CALENDAR_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
