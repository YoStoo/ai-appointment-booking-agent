"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WeekCalendar } from "@/components/WeekCalendar";
import { VoiceStudio } from "@/components/VoiceStudio";
import { PRESET_BUSINESSES, cloneBusiness } from "@/lib/businesses";
import { bookingEvent, sampleEvents } from "@/lib/calendar";
import type { Booking, ChatTurn, Lead, OwnerNotification } from "@/lib/types";

type PhoneMode = "home" | "calling" | "missed" | "messages";
type Tab = "sms" | "voice";

export function DemoStudio() {
  const [businessId, setBusinessId] = useState(PRESET_BUSINESSES[0].id);
  const business = useMemo(
    () => cloneBusiness(PRESET_BUSINESSES.find((item) => item.id === businessId) ?? PRESET_BUSINESSES[0]),
    [businessId],
  );
  const [tab, setTab] = useState<Tab>("sms");
  const [mode, setMode] = useState<PhoneMode>("home");
  const [banner, setBanner] = useState(false);
  const [thread, setThread] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [lead, setLead] = useState<Lead>({});
  const [booking, setBooking] = useState<Booking | null>(null);
  const [ownerNotice, setOwnerNotice] = useState<OwnerNotification | null>(null);
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const timeZone = "America/New_York";
  const threadRef = useRef<HTMLDivElement>(null);
  const phoneWrapRef = useRef<HTMLDivElement>(null);
  const callTimers = useRef<number[]>([]);

  const suggestions = ["Roof is leaking", "412 Oak Street", "Water coming in", "I'm Sarah", "1"];
  const calendarEvents = useMemo(() => {
    const anchor = booking ? new Date(booking.slotStartIso) : new Date();
    const samples = sampleEvents(business, timeZone, anchor);
    const booked = booking ? [bookingEvent(booking)] : [];
    return [...samples, ...booked];
  }, [business, booking, timeZone]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [thread, typing, mode]);

  useEffect(() => () => clearCallTimers(), []);

  function clearCallTimers() {
    for (const id of callTimers.current) window.clearTimeout(id);
    callTimers.current = [];
  }

  function later(fn: () => void, ms: number) {
    const id = window.setTimeout(fn, ms);
    callTimers.current.push(id);
  }

  function resetDemo() {
    clearCallTimers();
    setMode("home");
    setBanner(false);
    setThread([]);
    setDraft("");
    setLead({});
    setBooking(null);
    setOwnerNotice(null);
    setTyping(false);
    setBusy(false);
  }

  function startCall() {
    if (mode !== "home") return;
    clearCallTimers();
    const autoText = business.autoText;
    setMode("calling");
    later(() => {
      setMode("missed");
      later(() => {
        setBanner(true);
        setThread([{ role: "assistant", text: autoText }]);
        later(() => {
          setBanner(false);
          setMode("messages");
        }, 1400);
      }, 1100);
    }, 3200);
  }

  async function sendMessage(text: string) {
    const message = text.trim();
    if (!message || busy || mode !== "messages") return;
    setDraft("");
    setBusy(true);
    const history = thread;
    setThread((items) => [...items, { role: "customer", text: message }]);
    setTyping(true);

    try {
      const response = await fetch("/api/demo/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          business,
          lead,
          history,
          message,
          timeZone,
          booking,
        }),
      });
      const data = (await response.json()) as {
        reply?: string;
        lead?: Lead;
        booking?: Booking | null;
        ownerNotification?: OwnerNotification | null;
      };
      await wait(700);
      setTyping(false);
      const reply = cleanBubble(data.reply);
      if (!reply) {
        setThread((items) => [
          ...items,
          {
            role: "assistant",
            text: "Thanks for the message. What's going on at the property, and what's the street address or neighborhood?",
          },
        ]);
        return;
      }
      if (data.lead && Object.keys(data.lead).length > 0) setLead(data.lead);
      setThread((items) => [...items, { role: "assistant", text: reply }]);
      if ("booking" in data) setBooking(data.booking ?? null);
      const notice = data.ownerNotification;
      if (notice?.text) later(() => setOwnerNotice(notice), 700);
    } catch {
      setTyping(false);
      setThread((items) => [
        ...items,
        {
          role: "assistant",
          text: "Thanks for the message. What's going on at the property, and what's the street address or neighborhood?",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="demo-toolbar">
        <label>
          Sample business
          <select
            value={businessId}
            onChange={(event) => {
              setBusinessId(event.target.value);
              resetDemo();
            }}
          >
            {PRESET_BUSINESSES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <div className="demo-tabs">
          <button type="button" className={tab === "sms" ? "active" : ""} onClick={() => setTab("sms")}>
            Missed call text back
          </button>
          <button type="button" className={tab === "voice" ? "active" : ""} onClick={() => setTab("voice")}>
            Voice receptionist
          </button>
        </div>
      </div>

      {tab === "voice" ? (
        <VoiceStudio business={business} onBooking={setBooking} booking={booking} />
      ) : (
        <div className="demo-layout">
          <div className="phone-wrap" ref={phoneWrapRef}>
            <div className="phone">
              <div className="phone-notch" />
              <div className="phone-screen">
                <div className="status-bar">
                  <span>{clockLabel()}</span>
                  <span>5G</span>
                </div>

                {banner && (
                  <button
                    className="banner"
                    onClick={() => {
                      setBanner(false);
                      setMode("messages");
                    }}
                  >
                    <small>Messages · now</small>
                    <div>
                      <strong>{business.name}</strong>
                      <div>{business.autoText}</div>
                    </div>
                  </button>
                )}

                {mode === "home" && (
                  <div className="home-screen">
                    <div className="avatar">{business.owner.slice(0, 1)}</div>
                    <strong>{business.name}</strong>
                    <span>{business.phoneLabel}</span>
                    <p className="phone-hint">Call the shop, let it ring out, then text back.</p>
                    <button className="call-btn" onClick={startCall} aria-label="Call the business">
                      Call
                    </button>
                    <button className="btn btn-primary" onClick={startCall}>
                      Call the business
                    </button>
                  </div>
                )}

                {mode === "calling" && (
                  <div className="call-screen">
                    <div className="ring-pulse">
                      <div className="avatar">{business.owner.slice(0, 1)}</div>
                    </div>
                    <strong>{business.name}</strong>
                    <span>Calling…</span>
                  </div>
                )}

                {mode === "missed" && (
                  <div className="missed-screen">
                    <div className="avatar">{business.owner.slice(0, 1)}</div>
                    <strong>{business.name}</strong>
                    <span>No answer</span>
                  </div>
                )}

                {mode === "messages" && (
                  <div className="messages">
                    <div className="msg-header">
                      <strong>{business.name}</strong>
                      <span>Text message</span>
                    </div>
                    <div className="thread" ref={threadRef}>
                      {thread.map((turn, index) => (
                        <div key={`${turn.role}-${index}`} className={`bubble ${turn.role}`}>
                          {turn.text}
                        </div>
                      ))}
                      {typing && <div className="typing">Office is typing…</div>}
                    </div>
                    {!booking && (
                      <div className="suggest">
                        {suggestions.map((item) => (
                          <button
                            key={item}
                            type="button"
                            className={item === "1" ? "suggest-pick" : undefined}
                            onClick={() => sendMessage(item)}
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    )}
                    <form
                      className="composer"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void sendMessage(draft);
                      }}
                    >
                      <input
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        placeholder={booking ? "Ask a question or change the visit" : "Text the business"}
                        disabled={busy}
                      />
                      <button type="submit" disabled={busy || !draft.trim()}>
                        Send
                      </button>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>

          <section className="panel calendar-panel">
            <div className="dash-head">
              <div>
                <h2>{business.name}</h2>
                <p className="muted">Sample week calendar</p>
              </div>
              <button className="btn btn-secondary" onClick={resetDemo}>
                Reset
              </button>
            </div>

            <WeekCalendar
              events={calendarEvents}
              timeZone={timeZone}
              highlightId={booking?.id}
              anchorIso={booking?.slotStartIso}
            />

            {booking && (
              <p className="booked-note">
                Booked {booking.customerName} for {booking.slotLabel}. {booking.issue}
                {booking.location ? ` · ${booking.location}` : ""}
              </p>
            )}
          </section>
        </div>
      )}

      {ownerNotice && (
        <div className="owner-notice" role="status" aria-live="polite">
          <div className="owner-notice-card">
            <div className="owner-notice-head">
              <small>Messages · now</small>
              <button type="button" onClick={() => setOwnerNotice(null)}>
                Close
              </button>
            </div>
            <strong>{business.name}</strong>
            <p>{ownerNotice.text}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function cleanBubble(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (/[{}[\]]/.test(text) || /```/.test(text)) return null;
  if (/"\s*(reply|slotId|book)\s*"\s*:/.test(text)) return null;
  if (/\b(AbortError|authentication_error|http_\d{3}|internal server error|invalid request)\b/i.test(text)) return null;
  return text.slice(0, 400);
}

function clockLabel() {
  return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
