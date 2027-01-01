import type { ChatTurn } from "./types";

export type ReplyLanguage = "en" | "es";

const SPANISH_MARK =
  /[áéíóúñ¿¡]/i;
const SPANISH_WORDS =
  /\b(hola|gracias|tienes|tiene|techo|nuevo|eres|persona|verdad|direccion|dirección|nombre|gotera|filtrando|filtracion|filtración|manana|mañana|jueves|viernes|lunes|martes|miercoles|miércoles|sabado|sábado|domingo|cancelar|visita|horario|horarios|ninguno|ninguna|sirve|sirven|huele|usted|ustedes|quiero|necesito|puedo|puede|buenos|buenas|por favor|tambien|también|donde|dónde|cuando|cuándo|cuanto|cuánto|precio|ayuda|emergencia|agua|casa)\b/i;
const ENGLISH_WORDS =
  /\b(the|you|your|are|is|real|person|thanks|thank|roof|leaking|leak|thursday|friday|monday|tuesday|wednesday|saturday|sunday|please|what|when|where|how|much|cancel|appointment|visit|tomorrow|today|morning|afternoon|none|work|hello|hi|yes|okay|address|name)\b/i;

export function isMixedLanguage(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  const spanish = SPANISH_MARK.test(value) || SPANISH_WORDS.test(value);
  const english = ENGLISH_WORDS.test(value);
  return spanish && english;
}

export function detectMessageLanguage(text: string): ReplyLanguage | null {
  const value = text.trim();
  if (!value) return null;
  const spanish = SPANISH_MARK.test(value) || SPANISH_WORDS.test(value);
  const english = ENGLISH_WORDS.test(value);
  if (spanish && english) return null;
  if (spanish) return "es";
  if (english) return "en";
  return null;
}

export function isLanguageNeutral(text: string): boolean {
  return /^(ok|okay|yes|yep|si|sí|thanks|thank you|gracias|sure|sounds good|\d{1,2}(:\d{2})?\s*(am|pm)?)$/i.test(text.trim());
}

export function replyLanguage(history: ChatTurn[], text: string): ReplyLanguage {
  if (isMixedLanguage(text)) return "en";
  if (!isLanguageNeutral(text)) {
    const latest = detectMessageLanguage(text);
    if (latest) return latest;
  }
  for (const turn of [...history].reverse()) {
    if (turn.role !== "customer") continue;
    const previous = detectMessageLanguage(turn.text);
    if (previous) return previous;
  }
  return "en";
}

export function replyLooksSpanish(text: string): boolean {
  return detectMessageLanguage(text) === "es" || /[áéíóúñ¿¡]/i.test(text);
}

export function replyLooksEnglish(text: string): boolean {
  return detectMessageLanguage(text) === "en";
}
