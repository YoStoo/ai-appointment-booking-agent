export const VOICE_MAX_CALL_SECONDS = 360;
export const VOICE_DIAL_TIMEOUT_SECONDS = 12;
export const VOICE_CALLS_PER_PHONE_PER_DAY = 5;
export const VOICE_CALLS_PER_DAY = 40;
export const VOICE_TEST_CALLER_ALLOWLIST = ["+15555550999"] as const;
export const TEST_CALLER_OWNER_PHONE = "+15555550199";
export const TEST_BOOKING_TTL_MS = 60 * 60 * 1000;

export function voiceCallerExemptFromCaps(phone: string): boolean {
  const normalized = phone.trim();
  if ((VOICE_TEST_CALLER_ALLOWLIST as readonly string[]).includes(normalized)) return true;
  const extra = process.env.VOICE_TEST_CALLER?.trim() ?? "";
  return Boolean(extra) && normalized === extra;
}
export const VOICE_AGENT_DONE_PATH = "/api/twilio/voice-agent-done";

export const VOICE_LIMIT_GREETING =
  "This demo line has reached today's call limit. We'll send you a text so you can still book. Message and data rates may apply. Reply STOP to opt out.";
