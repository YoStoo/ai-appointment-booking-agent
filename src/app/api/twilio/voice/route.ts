import { twilioConfigured } from "@/lib/config";
import { isUsablePhone } from "@/lib/phone";
import { readTwilioForm, twiml } from "@/lib/twilio";
import { limitReachedTwiml, missedCallFallback, voiceAgentTwiml } from "@/lib/voice-agent";
import { markVoiceCall } from "@/lib/voice-store";
import { saveSetting } from "@/lib/live-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 20;

export async function POST(request: Request) {
  if (!twilioConfigured()) {
    return new Response("Twilio is not configured.", { status: 503 });
  }

  const params = await readTwilioForm(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const callSid = params.CallSid ?? "";
  const from = params.From ?? "";
  void saveSetting("voice_last_webhook_at", new Date().toISOString()).catch(() => undefined);

  if (isUsablePhone(from)) {
    try {
      const agent = await voiceAgentTwiml({ callSid, from });
      if (agent === "limit") {
        void saveSetting("voice_last_webhook_result", "limit").catch(() => undefined);
        const fallback = await missedCallFallback({ callSid, from });
        return twiml(fallback === "<Hangup/>" ? fallback : limitReachedTwiml());
      }
      if (agent) {
        void saveSetting("voice_last_webhook_result", "dial_sip").catch(() => undefined);
        return twiml(agent);
      }
      void saveSetting("voice_last_webhook_result", "agent_unavailable").catch(() => undefined);
    } catch (error) {
      console.error("voice agent start failed", error instanceof Error ? error.message : "unknown");
      void saveSetting("voice_last_webhook_result", "start_failed").catch(() => undefined);
      if (callSid) {
        await markVoiceCall({ callSid, outcome: "failed", detail: "start_failed" }).catch(() => undefined);
      }
    }
  } else {
    await saveSetting("voice_last_webhook_result", "unusable_caller").catch(() => undefined);
  }

  return twiml(await missedCallFallback({ callSid, from }));
}
