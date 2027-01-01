import { twilioConfigured } from "@/lib/config";
import { textBackMissedCall } from "@/lib/missed-call";
import { readTwilioForm } from "@/lib/twilio";

export const dynamic = "force-dynamic";

const MISSED = new Set(["no-answer", "busy", "failed", "canceled"]);

export async function POST(request: Request) {
  if (!twilioConfigured()) return new Response("Twilio is not configured.", { status: 503 });
  const params = await readTwilioForm(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const status = params.CallStatus ?? "";
  const callSid = params.CallSid ?? "";
  const from = params.From ?? "";
  if (MISSED.has(status) && callSid && from) {
    try {
      await textBackMissedCall({ callSid, from });
    } catch (error) {
      console.error("voice-status text failed", error instanceof Error ? error.message : "unknown");
    }
  }

  return new Response("ok", { status: 200 });
}
