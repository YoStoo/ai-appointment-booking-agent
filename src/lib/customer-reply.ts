const FALLBACK =
  "Thanks for the message. What's going on at the property, and what's the street address or neighborhood?";

export function customerFallbackReply(): string {
  return FALLBACK;
}

export function cleanCustomerReply(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let text = raw.trim();
  if (!text) return null;

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) text = fenced[1].trim();
  text = text.replace(/```(?:json)?/gi, "").trim();

  const extracted = extractReplyField(text);
  if (extracted) text = extracted;

  text = text.replace(/\s+/g, " ").trim();
  if (!text || looksUnsafe(text)) return null;
  return clipReply(text, 300);
}

function clipReply(text: string, max: number): string {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const sentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("! "), slice.lastIndexOf("? "), slice.lastIndexOf("— "));
  if (sentence >= 80) return slice.slice(0, sentence + 1).trim();
  const space = slice.lastIndexOf(" ");
  return (space >= 40 ? slice.slice(0, space) : slice).replace(/[,:;\-–—]\s*$/, "").trim();
}

function extractReplyField(text: string): string | null {
  const direct = readReply(text);
  if (direct) return direct;
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    const nested = readReply(match[0]);
    if (nested) return nested;
  }
  const field = text.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
  const partial = field?.[1] ?? text.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)$/)?.[1];
  if (!partial) return null;
  try {
    return JSON.parse(`"${partial}"`) as string;
  } catch {
    return partial;
  }
}

function readReply(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as { reply?: unknown };
    return typeof parsed.reply === "string" && parsed.reply.trim() ? parsed.reply.trim() : null;
  } catch {
    return null;
  }
}

function looksUnsafe(text: string): boolean {
  if (/[{}]/.test(text)) return true;
  if (/^\s*\[[\s\S]*\]\s*$/.test(text)) return true;
  if (/```/.test(text)) return true;
  if (/"\s*(reply|slotId|offeredSlotIds|book|name|issue|location)\s*"\s*:/.test(text)) return true;
  if (/\b(slotId|offeredSlotIds)\b/.test(text)) return true;
  if (/\b(AbortError|ECONNRESET|ECONNREFUSED|authentication_error|stack trace|traceback)\b/i.test(text)) return true;
  if (/\b(http_\d{3}|internal server error|invalid request|too many demo messages)\b/i.test(text)) return true;
  if (/^\s*(function|const|let|var|import|export|class|return)\b/.test(text)) return true;
  if (/=>|<\/?[a-z][\s\S]*>/i.test(text)) return true;
  return false;
}
