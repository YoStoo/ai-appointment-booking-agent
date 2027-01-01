export function configuredPublicAppUrl(): string {
  const raw = process.env.TWILIO_WEBHOOK_BASE_URL?.trim() || process.env.APP_BASE_URL?.trim() || "";
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin;
  } catch {
    return "";
  }
}
