"use client";

import { useState } from "react";
import type { Booking, BusinessProfile, ChatTurn } from "@/lib/types";

type VoiceState = {
  history: ChatTurn[];
  lead: Record<string, unknown>;
  booking: Booking | null;
  callbackConfirmed: boolean;
  ended: boolean;
};

export function VoiceStudio({
  business,
  booking,
  onBooking,
}: {
  business: BusinessProfile;
  booking: Booking | null;
  onBooking: (booking: Booking | null) => void;
}) {
  const [state, setState] = useState<VoiceState>({
    history: [],
    lead: {},
    booking: null,
    callbackConfirmed: false,
    ended: false,
  });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy || state.ended) return;
    setDraft("");
    setBusy(true);
    try {
      const response = await fetch("/api/demo/voice", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ business, state, message }),
      });
      const data = (await response.json()) as { reply?: string; state?: VoiceState };
      if (data.state) {
        setState(data.state);
        onBooking(data.state.booking);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel voice-panel">
      <div className="dash-head">
        <div>
          <h2>{business.name} receptionist</h2>
          <p className="muted">Type what a caller would say. This is a text stand-in for the phone agent.</p>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => {
            setState({ history: [], lead: {}, booking: null, callbackConfirmed: false, ended: false });
            onBooking(null);
          }}
        >
          Reset call
        </button>
      </div>
      <div className="thread voice-thread">
        {state.history.length === 0 && (
          <p className="muted">Start with something like: Hi, my roof is leaking at 412 Oak Street.</p>
        )}
        {state.history.map((turn, index) => (
          <div key={`${turn.role}-${index}`} className={`bubble ${turn.role === "customer" ? "customer" : "assistant"}`}>
            {turn.text}
          </div>
        ))}
      </div>
      <form
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={state.ended ? "Call ended" : "Speak as the caller"}
          disabled={busy || state.ended}
        />
        <button type="submit" disabled={busy || !draft.trim() || state.ended}>
          Send
        </button>
      </form>
      {booking && (
        <p className="booked-note">
          Booked {booking.customerName} for {booking.slotLabel}.
        </p>
      )}
    </section>
  );
}
