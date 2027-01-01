import { textBackMissedCall } from "./missed-call";
import { missedCallGreeting } from "./live-copy";
import { getLiveBusiness } from "./live-store";
import { isUsablePhone } from "./phone";
import { VOICE_LIMIT_GREETING } from "./voice-limits";
import { defaultLiveBusiness } from "./businesses";

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function missedCallTwiml(): Promise<string> {
  let name = defaultLiveBusiness().name;
  try {
    name = (await getLiveBusiness()).name || name;
  } catch {
    // Keep the saved default name if the business profile cannot be read.
  }
  return `<Say voice="Polly.Joanna">${escapeXml(missedCallGreeting(name))}</Say><Hangup/>`;
}

export function limitReachedTwiml(): string {
  return `<Say voice="Polly.Joanna">${escapeXml(VOICE_LIMIT_GREETING)}</Say><Hangup/>`;
}

export async function missedCallFallback(options: { callSid: string; from: string }): Promise<string> {
  if (options.callSid && isUsablePhone(options.from)) {
    try {
      await textBackMissedCall({ callSid: options.callSid, from: options.from });
    } catch (error) {
      console.error("missed-call text failed", error instanceof Error ? error.message : "unknown");
    }
  }
  if (!isUsablePhone(options.from)) return "<Hangup/>";
  return missedCallTwiml();
}

export async function voiceAgentTwiml(options: { callSid: string; from: string }): Promise<string | null> {
  void options;
  // Portfolio mode never places a live voice session.
  return null;
}
