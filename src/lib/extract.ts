import type { ChatTurn, Lead, Slot } from "./types";

const PRICE_RE = /\b(price|cost|quote|how much|estimate|cu[aá]nto|cuesta|precio|cotizaci[oó]n)\b|\$\s?\d/i;
const STOP_RE = /^(stop|unsubscribe|cancel|end|quit)$/i;
const HELP_RE = /^(help|info)$/i;

export function isStopMessage(text: string): boolean {
  return STOP_RE.test(text.trim());
}

export function isHelpMessage(text: string): boolean {
  return HELP_RE.test(text.trim());
}

export function asksAboutPrice(text: string): boolean {
  return PRICE_RE.test(text);
}

export function mergeLeadFromText(lead: Lead, text: string, slots: Slot[], history: ChatTurn[] = []): Lead {
  const next: Lead = { ...lead };
  const trimmed = text.trim();
  if (!trimmed) return next;

  if (asksAboutPrice(trimmed)) next.askedPrice = true;

  const name = extractName(trimmed, history);
  if (name && (!lead.name || introducesName(trimmed) || askedForName(history))) next.name = name;

  const urgency = extractUrgency(trimmed);
  if (urgency) next.urgency = urgency;

  const location = extractLocation(trimmed);
  if (location) next.location = location;

  const slot = matchSlot(trimmed, slots, next.offeredSlotIds);
  if (slot) next.slotId = slot.id;

  if (looksLikeIssue(trimmed, next) && (!next.issue || (!looksLikeJob(next.issue) && looksLikeJob(trimmed)))) {
    next.issue = clipIssue(trimmed);
  }

  return next;
}

export function matchSlot(text: string, slots: Slot[], offeredSlotIds?: string[]): Slot | null {
  if (!offeredSlotIds?.length) return null;
  const offered = offeredSlotIds
    .map((id) => slots.find((slot) => slot.id === id))
    .filter((slot): slot is Slot => Boolean(slot));
  if (offered.length === 0) return null;

  const lower = text.trim().toLowerCase();
  const numberMatch = lower.match(/^(?:option\s*)?([1-3])(?:\b|[.)])/) || lower.match(/\b(?:the\s+)?(first|second|third|1st|2nd|3rd)\b/);
  if (numberMatch) {
    const token = numberMatch[1];
    const index =
      token === "1" || token === "first" || token === "1st"
        ? 0
        : token === "2" || token === "second" || token === "2nd"
          ? 1
          : 2;
    return offered[index] ?? null;
  }

  for (const slot of offered) {
    if (lower.includes(slot.label.toLowerCase())) return slot;
  }

  const spoken = lower.match(/\b(\d{1,2})(?::([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/);
  if (spoken) {
    const hour = Number(spoken[1]);
    const minute = spoken[2] ?? "00";
    const suffix = spoken[3].startsWith("p") ? "pm" : "am";
    const hits = offered.filter((slot) => {
      const labelTime = slot.label.toLowerCase().match(/\b(\d{1,2}):([0-5]\d)\s*(am|pm)\b/);
      return Boolean(labelTime && Number(labelTime[1]) === hour && labelTime[2] === minute && labelTime[3] === suffix);
    });
    if (hits.length >= 1) return hits[0];
  }

  if (/\btomorrow\b/.test(lower)) {
    const tomorrow = offered.filter((slot) => slot.label.toLowerCase().startsWith("tomorrow"));
    if (/\bmorning\b/.test(lower)) {
      return tomorrow.find((slot) => /\bam\b/i.test(slot.label)) ?? tomorrow[0] ?? null;
    }
    if (/\bafternoon\b/.test(lower)) {
      return tomorrow.find((slot) => /\bpm\b/i.test(slot.label)) ?? tomorrow[0] ?? null;
    }
    if (tomorrow.length === 1) return tomorrow[0];
  }

  return null;
}

const CALENDAR_NAME_WORDS = new Set(
  [
    "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
    "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sept", "sep", "oct", "nov", "dec",
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
    "lunes", "martes", "miercoles", "miércoles", "jueves", "viernes", "sabado", "sábado", "domingo",
  ].map((word) => word.toLowerCase()),
);

const NEVER_NAME_WORDS = new Set(
  [
    "tomorrow", "today", "tonight", "morning", "afternoon", "evening", "week",
    "hello", "hi", "hey", "yes", "no", "ok", "okay", "thanks", "thank", "cancel", "urgent", "emergency",
    "hola", "gracias", "manana", "mañana",
  ].map((word) => word.toLowerCase()),
);

export function isReservedLeadName(value: string): boolean {
  return isNeverName(value) || isCalendarName(value);
}

export function isCalendarName(value: string): boolean {
  const words = nameWords(value);
  return words.length > 0 && words.every((word) => CALENDAR_NAME_WORDS.has(word));
}

export function askedForName(history: ChatTurn[]): boolean {
  const last = [...history].reverse().find((turn) => turn.role === "assistant")?.text ?? "";
  return /\b(name|nombre)\b/i.test(last) && /\b(what|which|best|put|your|su|tu|cuál|cual|what's|whats)\b/i.test(last);
}

export function hasSchedulingLanguage(text: string): boolean {
  if (introducesName(text)) return false;
  return /\b(times?|openings?|available|availability|schedule|book|appointment|next week|tomorrow|today|tonight|morning|afternoon|evening|am|pm|\d{1,2}(:\d{2})?\s*(am|pm)|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(
    text,
  );
}

export function canAcceptCalendarName(name: string, text: string, history: ChatTurn[] = []): boolean {
  if (!isCalendarName(name) && !nameWords(name).some((word) => CALENDAR_NAME_WORDS.has(word))) return true;
  if (introducesName(text) || isFullCalendarName(text)) return true;
  if (!askedForName(history)) return false;
  if (hasExtraSchedulingLanguage(text)) return false;
  return isNameOnlyReply(text);
}

function introducesName(text: string): boolean {
  return /\b(?:i(?:'m| am)|this is|it(?:'s| is)|my name is|name(?:'s| is)|me llamo|mi nombre es)\b/i.test(text);
}

const NAME_STOP_WORDS = new Set(
  [
    "and", "but", "or", "i", "im", "i'm", "my", "for", "with", "at", "from",
    "calling", "texting", "need", "want", "have", "the", "a", "an", "to",
    "near", "in", "by", "around", "looking", "having", "dealing", "trying",
    "located", "living", "off", "on",
    "y", "pero", "o", "mi", "para", "con", "de", "necesito", "quiero",
  ].map((word) => word.toLowerCase()),
);

export function cleanExtractedName(value: string): string {
  const kept: string[] = [];
  for (const word of value.trim().split(/\s+/)) {
    const clean = cleanWord(word);
    if (!clean || NAME_STOP_WORDS.has(clean) || NEVER_NAME_WORDS.has(clean)) break;
    kept.push(word.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ'-]/g, ""));
    if (kept.length === 2) break;
  }
  return kept.filter(Boolean).join(" ");
}

function extractName(text: string, history: ChatTurn[]): string | undefined {
  const match = text.match(
    /\b(?:i(?:'m| am)|this is|it(?:'s| is)|my name is|name(?:'s| is)|me llamo|mi nombre es)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+)?)/i,
  );
  if (match?.[1]) {
    const cleaned = cleanExtractedName(match[1]);
    if (cleaned && acceptableName(cleaned, text, history)) return titleName(cleaned);
  }
  if (isFullCalendarName(text.trim())) return text.trim();
  if (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?$/i.test(text.trim()) && text.trim().split(/\s+/).length <= 2) {
    const bare = cleanExtractedName(text.trim());
    if (bare && acceptableName(bare, text, history)) return bare;
  }
  return undefined;
}

function acceptableName(name: string, text: string, history: ChatTurn[]): boolean {
  if (isNeverName(name)) return false;
  if (nameWords(name).some((word) => CALENDAR_NAME_WORDS.has(word))) {
    return canAcceptCalendarName(name, text, history);
  }
  return true;
}

function isNeverName(value: string): boolean {
  const words = nameWords(value);
  return words.length === 0 || words.every((word) => NEVER_NAME_WORDS.has(word));
}

function isFullCalendarName(text: string): boolean {
  const words = text.trim().split(/\s+/);
  if (words.length !== 2) return false;
  return CALENDAR_NAME_WORDS.has(cleanWord(words[0])) && !CALENDAR_NAME_WORDS.has(cleanWord(words[1])) && !NEVER_NAME_WORDS.has(cleanWord(words[1]));
}

function isNameOnlyReply(text: string): boolean {
  return /^[A-Za-zÁÉÍÓÚÑáéíóúñ]+(?:\s+[A-Za-zÁÉÍÓÚÑáéíóúñ]+)?$/.test(text.trim());
}

function hasExtraSchedulingLanguage(text: string): boolean {
  return /\b(times?|openings?|available|availability|schedule|book|appointment|next week|tomorrow|today|tonight|morning|afternoon|evening|am|pm|\d)\b/i.test(text);
}

function nameWords(value: string): string[] {
  return value
    .trim()
    .split(/\s+/)
    .map(cleanWord)
    .filter(Boolean);
}

function cleanWord(value: string): string {
  return value.toLowerCase().replace(/[^a-záéíóúñ]/gi, "");
}

function titleName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function extractUrgency(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/\b(emergency|asap|right now|flooding|gushing|sparking|no heat|no power|urgent|dripping now|coming in)\b/.test(lower)) {
    return "Urgent — needs attention soon";
  }
  if (/\b(not urgent|whenever|no rush|this week|flexible|can wait)\b/.test(lower)) {
    return "Flexible — can wait for an open slot";
  }
  if (/\b(today|tonight|tomorrow)\b/.test(lower) && /\b(need|want|come|asap)\b/.test(lower)) {
    return "Soon — hoping for a near-term visit";
  }
  return undefined;
}

function extractLocation(text: string): string | undefined {
  const address = text.match(
    /\b\d{1,6}\s+[A-Za-z0-9.'\- ]{2,40}\s(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|way|ct|court|pl|place)\b\.?/i,
  );
  if (address?.[0]) return address[0].replace(/\s+/g, " ").trim();

  const inPlace = text.match(/\b(?:in|near|at)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)/);
  if (inPlace?.[1] && !/^(The|This|That|My|Our)$/.test(inPlace[1])) return inPlace[1];

  const zip = text.match(/\b\d{5}(?:-\d{4})?\b/);
  if (zip?.[0]) return zip[0];

  return undefined;
}

function looksLikeIssue(text: string, lead: Lead): boolean {
  if (text.length < 4) return false;
  if (matchSlot(text, [], lead.offeredSlotIds)) return false;
  if (/^[1-3]$/.test(text.trim())) return false;
  if (extractName(text, []) && text.split(" ").length <= 3) return false;
  if (hasSchedulingLanguage(text) && text.split(/\s+/).length <= 6 && !looksLikeJob(text)) return false;
  if (asksAboutPrice(text) && text.split(" ").length < 8) return false;
  if (isSmallTalk(text)) return false;
  return /[a-z]/i.test(text);
}

function isSmallTalk(text: string): boolean {
  return /\b(are you (a )?(bot|real|human|person)|weather|joke)\b/i.test(text) && !looksLikeJob(text);
}

function looksLikeJob(text: string): boolean {
  return /\b(leak|leek|roof|shingle|gutter|water|ceiling|celing|storm|drip|flood|gotera|filtr|techo|goter)\w*\b/i.test(text);
}

function clipIssue(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 180);
}
