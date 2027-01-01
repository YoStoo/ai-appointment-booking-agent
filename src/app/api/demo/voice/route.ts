import { sanitizeBusiness } from "@/lib/businesses";
import { emptyVoiceState, runVoiceTurn, type VoiceSimState } from "@/lib/voice-sim";
import type { Booking, ChatTurn, Lead } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  if (!message) return Response.json({ error: "Message required." }, { status: 400 });

  const result = await runVoiceTurn({
    business: sanitizeBusiness(raw.business),
    state: sanitizeState(raw.state),
    callerText: message,
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

function sanitizeState(value: unknown): VoiceSimState {
  if (!value || typeof value !== "object") return emptyVoiceState();
  const raw = value as Record<string, unknown>;
  const history = Array.isArray(raw.history)
    ? raw.history
        .slice(-24)
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const row = item as Record<string, unknown>;
          const role = row.role === "assistant" ? "assistant" : row.role === "customer" ? "customer" : null;
          const text = typeof row.text === "string" ? row.text.trim().slice(0, 400) : "";
          if (!role || !text) return null;
          return { role, text } as ChatTurn;
        })
        .filter((item): item is ChatTurn => item !== null)
    : [];
  return {
    history,
    lead: raw.lead && typeof raw.lead === "object" ? (raw.lead as Lead) : {},
    booking: raw.booking && typeof raw.booking === "object" ? (raw.booking as Booking) : null,
    callbackConfirmed: raw.callbackConfirmed === true,
    ended: raw.ended === true,
  };
}
