import { createHmac, timingSafeEqual } from "node:crypto";

export const VOICE_SESSION_HOLD_PATH = "/api/xai/sip-session";
const HOLD_TOLERANCE_SECONDS = 60;

export function signVoiceHold(options: {
  secret: string;
  callId: string;
  phone: string;
  timestamp: string;
}): string {
  const secret = options.secret.trim();
  if (!secret) return "";
  return createHmac("sha256", secret)
    .update(`${options.timestamp}.${options.callId}.${options.phone}`)
    .digest("hex");
}

export function verifyVoiceHold(options: {
  secret: string;
  callId: string;
  phone: string;
  timestamp: string;
  signature: string;
  nowSeconds?: number;
}): boolean {
  const stamped = Number(options.timestamp);
  if (!Number.isFinite(stamped)) return false;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - stamped) > HOLD_TOLERANCE_SECONDS) return false;
  const expected = signVoiceHold(options);
  const given = options.signature.trim().toLowerCase();
  if (!expected || given.length !== expected.length) return false;
  try {
    return timingSafeEqual(Buffer.from(given, "utf8"), Buffer.from(expected, "utf8"));
  } catch {
    return false;
  }
}
