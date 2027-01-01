"use client";

import { CALENDAR_HOURS, eventHourKey, weekDays, type CalendarEvent } from "@/lib/calendar";

export function WeekCalendar({
  events,
  timeZone,
  highlightId,
  anchorIso,
}: {
  events: CalendarEvent[];
  timeZone: string;
  highlightId?: string;
  anchorIso?: string;
}) {
  const days = weekDays(timeZone, anchorIso ? new Date(anchorIso) : new Date());
  const byCell = new Map<string, CalendarEvent>();
  for (const event of events) {
    byCell.set(eventHourKey(event, timeZone), event);
  }

  return (
    <div className="calendar-shell">
      <div className="calendar-banner">
        Sample week calendar · placeholder jobs are fake examples, not real customers
      </div>
      <p className="calendar-hint">Swipe sideways to see the rest of the week.</p>
      <div className="calendar-scroll">
        <div className="calendar-grid">
          <div className="calendar-corner" />
          {days.map((day) => (
            <div className="calendar-dayhead" key={day.key}>
              <strong>{day.label}</strong>
              <span>{day.dateLabel}</span>
            </div>
          ))}
          {CALENDAR_HOURS.map((hour) => (
            <div className="calendar-row" key={hour}>
              <div className="calendar-hour">{formatHour(hour)}</div>
              {days.map((day) => {
                const key = `${day.year}-${String(day.month).padStart(2, "0")}-${String(day.day).padStart(2, "0")}T${String(hour).padStart(2, "0")}`;
                const event = byCell.get(key);
                return (
                  <div className="calendar-cell" key={`${day.key}-${hour}`}>
                    {event && (
                      <article
                        className={`calendar-event ${event.kind} ${event.id === highlightId ? "pop" : ""}`}
                      >
                        <strong>{event.title}</strong>
                        {event.detail && event.detail !== event.title ? <span>{event.detail}</span> : null}
                      </article>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function formatHour(hour: number): string {
  const suffix = hour >= 12 ? "PM" : "AM";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
}
