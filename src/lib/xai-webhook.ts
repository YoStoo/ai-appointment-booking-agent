import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_SECONDS = 5 * 60;

export function verifyXaiWebhook(options: {
  secret: string;
  body: string;
  id: string;
  timestamp: string;
  signature: string;
  nowSeconds?: number;
}): boolean {
  const secret = options.secret.trim();
  const id = options.id.trim();
  const timestamp = options.timestamp.trim();
  const signature = options.signature.trim();
  if (!secret || !id || !timestamp || !signature) return false;

  const stamped = Number(timestamp);
  if (!Number.isFinite(stamped)) return false;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - stamped) > TOLERANCE_SECONDS) return false;

  const key = webhookKey(secret);
  if (!key) return false;
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${options.body}`).digest();

  for (const part of signature.split(" ")) {
    const value = part.includes(",") ? part.slice(part.indexOf(",") + 1) : part;
    let given: Buffer;
    try {
      given = Buffer.from(value, "base64");
    } catch {
      continue;
    }
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

export function signXaiWebhook(options: {
  secret: string;
  body: string;
  id: string;
  timestamp: string;
}): string {
  const key = webhookKey(options.secret);
  if (!key) return "";
  const digest = createHmac("sha256", key)
    .update(`${options.id}.${options.timestamp}.${options.body}`)
    .digest("base64");
  return `v1,${digest}`;
}

function webhookKey(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const key = Buffer.from(raw, "base64");
    return key.length > 0 ? key : null;
  } catch {
    return null;
  }
}
