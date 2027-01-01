const BLOCKED = new Set(["anonymous", "unknown", "restricted", "unavailable", "blocked"]);

export function normalizePhone(value: string): string {
  return value.trim();
}

export function toE164(value: string): string {
  const trimmed = value.trim().replace(/^whatsapp:/i, "");
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+") && /^[1-9]\d{9,14}$/.test(digits)) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (/^[1-9]\d{9,14}$/.test(digits)) return `+${digits}`;
  return "";
}

export function isUsablePhone(value: string): boolean {
  const phone = normalizePhone(value);
  if (!phone || BLOCKED.has(phone.toLowerCase())) return false;
  return /^\+[1-9]\d{9,14}$/.test(phone);
}

export function isOptOutKeyword(text: string): boolean {
  return /^(stop|stopall|unsubscribe|cancel|end|quit|stop all)$/i.test(text.trim());
}

export function isHelpKeyword(text: string): boolean {
  return /^(help|info)$/i.test(text.trim());
}

export function isOptInKeyword(text: string): boolean {
  return /^(start|unstop)$/i.test(text.trim());
}

export function isAffirmative(text: string): boolean {
  const value = text.trim().toLowerCase().replace(/[.!]+$/g, "");
  return /^(yes|y|yep|yeah|yup|ok|okay|sure|confirm|confirmed|sounds good|that works|book it|please book|i did|go ahead)$/.test(
    value,
  );
}

export function asksIfBooked(text: string): boolean {
  return /\b(did it book|am i booked|are we booked|is it booked|did (?:that|it) go through|you booked)\b/i.test(
    text.trim(),
  );
}
