import { createHash, randomBytes } from "node:crypto";
import { sql } from "./db";

export const DEMO_DAILY_MESSAGE_LIMIT = 20;
export const DEMO_GLOBAL_DAILY_MESSAGE_LIMIT = 400;
export const DEMO_MAX_MESSAGE_LENGTH = 500;
export const DEMO_VISITOR_COOKIE = "demo_vid";
export const DEMO_DAILY_LIMIT_REPLY =
  "You've hit today's demo message limit (20 messages). Try again tomorrow.";
export const DEMO_GLOBAL_LIMIT_REPLY =
  "The demo has reached today's message limit. Try again tomorrow.";

export function demoClientKey(raw: string): string {
  return createHash("sha256").update(raw.trim() || "unknown").digest("hex");
}

export function readDemoVisitorId(request: Request): { visitorId: string; issued: boolean } {
  const cookie = request.headers.get("cookie") ?? "";
  const match = cookie.match(/(?:^|;\s*)demo_vid=([a-f0-9]{32})(?:;|$)/);
  if (match?.[1]) return { visitorId: match[1], issued: false };
  return { visitorId: randomBytes(16).toString("hex"), issued: true };
}

export function demoVisitorCookie(visitorId: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${DEMO_VISITOR_COOKIE}=${visitorId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`;
}

export async function allowDemoDailyMessage(options: {
  visitorId: string;
  ip: string;
}): Promise<{ allowed: boolean; reason: "ok" | "visitor" | "ip" | "global" | "unavailable" }> {
  try {
    await sql("delete from demo_chat_usage where day < current_date - 2");
    const visitorCount = await bumpUsage("visitor", demoClientKey(options.visitorId));
    const ipCount = await bumpUsage("ip", demoClientKey(options.ip));
    const globalCount = await bumpUsage("global", "all");
    if (globalCount > DEMO_GLOBAL_DAILY_MESSAGE_LIMIT) return { allowed: false, reason: "global" };
    if (visitorCount > DEMO_DAILY_MESSAGE_LIMIT) return { allowed: false, reason: "visitor" };
    if (ipCount > DEMO_DAILY_MESSAGE_LIMIT) return { allowed: false, reason: "ip" };
    return { allowed: true, reason: "ok" };
  } catch {
    return { allowed: false, reason: "unavailable" };
  }
}

async function bumpUsage(scope: string, scopeKey: string): Promise<number> {
  const rows = await sql<{ message_count: number }>(
    `insert into demo_chat_usage (scope, scope_key, day, message_count)
     values ($1, $2, current_date, 1)
     on conflict (scope, scope_key, day) do update set
       message_count = demo_chat_usage.message_count + 1
     returning message_count`,
    [scope, scopeKey],
  );
  return rows[0]?.message_count ?? DEMO_GLOBAL_DAILY_MESSAGE_LIMIT + 1;
}
