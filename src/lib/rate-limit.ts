const hits = new Map<string, number[]>();
const MAX_KEYS = 500;

function prune(now: number, windowMs: number) {
  for (const [key, stamps] of hits) {
    const recent = stamps.filter((stamp) => now - stamp < windowMs);
    if (recent.length === 0) hits.delete(key);
    else hits.set(key, recent);
  }
  if (hits.size <= MAX_KEYS) return;
  const extra = hits.size - MAX_KEYS;
  let removed = 0;
  for (const key of hits.keys()) {
    hits.delete(key);
    removed += 1;
    if (removed >= extra) break;
  }
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  prune(now, windowMs);
  const recent = (hits.get(key) ?? []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function allowPaidDemoCall(clientKey = "unknown"): boolean {
  return rateLimit(`demo-llm:${clientKey}`, 24, 10 * 60 * 1000) && rateLimit("demo-llm-global", 180, 10 * 60 * 1000);
}

export function allowDemoChat(clientKey = "unknown"): boolean {
  return rateLimit(`demo-chat:${clientKey}`, 40, 10 * 60 * 1000) && rateLimit("demo-chat-global", 400, 10 * 60 * 1000);
}

export function allowDemoSuiteCall(): boolean {
  return rateLimit("demo-suite", 240, 60 * 60 * 1000);
}

export function dashboardFailuresLocked(clientKey = "unknown"): boolean {
  const now = Date.now();
  const recent = (hits.get(`dashboard-fail:${clientKey}`) ?? []).filter((stamp) => now - stamp < 10 * 60 * 1000);
  return recent.length >= 8;
}

export function recordDashboardFailure(clientKey = "unknown"): void {
  rateLimit(`dashboard-fail:${clientKey}`, 8, 10 * 60 * 1000);
}

export function clientRateKey(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  if (realIp) return realIp.slice(0, 80);
  const hops = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const raw = hops.length > 0 ? hops[hops.length - 1] : "unknown";
  return raw.slice(0, 80);
}
