import { createAnthropicMessage, logClaude } from "./anthropic";
import { getLlmConfig } from "./config";
import { cleanCustomerReply } from "./customer-reply";
import { canAcceptCalendarName, cleanExtractedName, isCalendarName, isReservedLeadName } from "./extract";
import { recordLlmTrace } from "./llm-trace";
import {
  asksAboutNextWeek,
  asksForOtherDays,
  lastOfferedIds,
  parseDayRequest,
  requestedMonth,
  slotInMonth,
  slotInNextWeek,
  slotMatchesDay,
  spreadAcrossDays,
} from "./schedule-intent";
import type { Booking, BusinessProfile, ChatTurn, Lead, Slot } from "./types";

type LlmPayload = {
  reply?: string;
  name?: string | null;
  issue?: string | null;
  location?: string | null;
  urgency?: string | null;
  slotId?: string | null;
  book?: boolean;
  reschedule?: boolean;
  cancel?: boolean;
  emergency?: boolean;
};

export type LlmTurnResult = {
  reply: string;
  lead: Lead;
  wantsBook: boolean;
  wantsReschedule: boolean;
  wantsCancel: boolean;
  wantsEmergency: boolean;
  provider: string;
  model: string;
};

export async function runLlmTurn(options: {
  business: BusinessProfile;
  lead: Lead;
  history: ChatTurn[];
  customerText: string;
  slots: Slot[];
  booking?: Booking | null;
  timeZone?: string;
  timeoutMs?: number;
}): Promise<LlmTurnResult | null> {
  const started = Date.now();
  const config = getLlmConfig();
  if (!config) {
    logReply("scripted", "no_model_key");
    logClaude(`anthropic_key_present=${Boolean(process.env.ANTHROPIC_API_KEY?.trim())}`);
    recordLlmTrace({
      allowLlm: true,
      provider: "scripted",
      reason: "no_model_key",
      detail: "",
      elapsedMs: Date.now() - started,
    });
    return null;
  }

  const timeZone = options.timeZone || "America/New_York";
  const highlighted = highlightSlots(options.slots, options.customerText, options.history, options.lead, timeZone);
  const system = buildSystemPrompt(
    options.business,
    options.lead,
    options.slots,
    highlighted,
    options.booking ?? null,
    options.customerText,
    timeZone,
  );

  const turns = [
    ...options.history.slice(-12).map((turn) => ({
      role: turn.role === "customer" ? "user" : "assistant",
      content: turn.text,
    })),
    { role: "user", content: options.customerText },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 45000);

  try {
    let content =
      config.provider === "anthropic"
        ? await completeAnthropic(config, system, turns, controller.signal)
        : await completeOpenAi(config, system, turns, controller.signal);
    let parsed = content ? parsePayload(content) : null;
    let reply = content
      ? cleanCustomerReply(typeof parsed?.reply === "string" ? parsed.reply : "") || cleanCustomerReply(content)
      : null;
    if (!reply && config.provider === "anthropic") {
      logReply(config.provider, "retry_unreadable_reply", config.model);
      content = await completeAnthropic(config, system, turns, controller.signal);
      parsed = content ? parsePayload(content) : null;
      reply = content
        ? cleanCustomerReply(typeof parsed?.reply === "string" ? parsed.reply : "") || cleanCustomerReply(content)
        : null;
    }
    if (!content) {
      logReply(config.provider, "empty_model_reply", config.model);
      recordLlmTrace({
        allowLlm: true,
        provider: config.provider,
        reason: "empty_model_reply",
        detail: config.model,
        elapsedMs: Date.now() - started,
      });
      return null;
    }
    if (!reply) {
      const detail = `${config.model} chars=${content.length} json=${content.includes("{") ? "yes" : "no"} parsed=${parsed ? "yes" : "no"}`;
      logReply(config.provider, "unreadable_model_reply", config.model, detail);
      recordLlmTrace({
        allowLlm: true,
        provider: config.provider,
        reason: "unreadable_model_reply",
        detail,
        elapsedMs: Date.now() - started,
      });
      return null;
    }

    const lead: Lead = { ...options.lead };
    const modelName = typeof parsed?.name === "string" ? cleanExtractedName(parsed.name) : "";
    if (modelName && acceptModelName(modelName, options.customerText, options.history)) {
      if (!options.lead.name || introducesModelName(options.customerText) || canAcceptCalendarName(modelName, options.customerText, options.history)) {
        lead.name = clip(modelName, 40);
      }
    }
    if (typeof parsed?.issue === "string" && parsed.issue.trim()) lead.issue = clip(parsed.issue, 180);
    if (typeof parsed?.location === "string" && parsed.location.trim()) lead.location = clip(parsed.location, 80);
    if (typeof parsed?.urgency === "string" && parsed.urgency.trim()) lead.urgency = clip(parsed.urgency, 80);
    if (typeof parsed?.slotId === "string" && options.slots.some((slot) => slot.id === parsed.slotId)) {
      lead.slotId = parsed.slotId;
    }
    reply = limitScheduleReply(repairRestrictedReply(reply, highlighted), highlighted);
    const mentioned = options.slots.filter((slot) => reply.includes(slot.label)).map((slot) => slot.id);
    if (mentioned.length > 0) lead.offeredSlotIds = mentioned;
    else if (!lead.offeredSlotIds?.length) lead.offeredSlotIds = highlighted.map((slot) => slot.id);
    logReply(config.provider, "answered", config.model);
    recordLlmTrace({
      allowLlm: true,
      provider: config.provider,
      reason: "answered",
      detail: config.model,
      elapsedMs: Date.now() - started,
    });
    return {
      reply,
      lead,
      wantsBook: Boolean(!options.booking && parsed?.book && lead.slotId && lead.issue && lead.location),
      wantsReschedule: Boolean(options.booking && parsed?.reschedule && lead.slotId),
      wantsCancel: Boolean(options.booking && parsed?.cancel),
      wantsEmergency: Boolean(parsed?.emergency),
      provider: config.provider,
      model: config.model,
    };
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError" ? "timeout" : "request_failed";
    const detail = error instanceof Error ? error.message : "unknown";
    logReply(config.provider, reason, config.model, detail);
    recordLlmTrace({
      allowLlm: true,
      provider: config.provider,
      reason,
      detail,
      elapsedMs: Date.now() - started,
    });
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function completeOpenAi(
  config: { apiKey: string; baseUrl: string; model: string },
  system: string,
  turns: { role: string; content: string }[],
  signal: AbortSignal,
): Promise<string | null> {
  const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.4,
      max_tokens: 280,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, ...turns],
    }),
    signal,
  });
  if (!response.ok) {
    await logHttpError("openai", config.model, response);
    return null;
  }
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content?.trim() || null;
}

async function completeAnthropic(
  config: { apiKey: string; baseUrl: string; model: string },
  system: string,
  turns: { role: string; content: string }[],
  signal: AbortSignal,
): Promise<string | null> {
  const model = config.model || "claude-haiku-5-5";
  const messages = anthropicMessages(turns);
  const primary = await createAnthropicMessage(
    config.apiKey,
    {
      model,
      max_tokens: 700,
      system,
      stream: false,
      thinking: { type: "disabled" },
      messages,
    },
    signal,
  );
  if (primary.ok) {
    if (primary.text) return primary.text;
    logReply("anthropic", "no_text_block", model, primary.stopReason || "empty");
    return null;
  }

  if (primary.status === 400) {
    logReply("anthropic", "retry_minimal_request", model, primary.detail);
    const retry = await createAnthropicMessage(
      config.apiKey,
      {
        model,
        max_tokens: 700,
        system,
        messages,
      },
      signal,
    );
    if (retry.ok) return retry.text || null;
    logReply("anthropic", `http_${retry.status}`, model, retry.detail);
    throw new Error(`http_${retry.status} ${retry.detail}`.trim());
  }

  logReply("anthropic", `http_${primary.status}`, model, primary.detail);
  throw new Error(`http_${primary.status} ${primary.detail}`.trim());
}

async function logHttpError(provider: string, model: string, response: Response) {
  logReply(provider, `http_${response.status}`, model, await readErrorDetail(response));
}

async function readErrorDetail(response: Response): Promise<string> {
  const raw = await response.text();
  try {
    const parsed = JSON.parse(raw) as {
      error?: { type?: string; message?: string };
      message?: string;
    };
    const type = parsed.error?.type || "";
    const message = parsed.error?.message || parsed.message || "";
    return redactSecrets(`${type} ${message}`.trim() || raw.slice(0, 240));
  } catch {
    return redactSecrets(raw.slice(0, 240));
  }
}

function anthropicMessages(turns: { role: string; content: string }[]) {
  const messages: { role: "user" | "assistant"; content: string }[] = [];
  for (const turn of turns) {
    const role = turn.role === "assistant" ? "assistant" : "user";
    const last = messages[messages.length - 1];
    if (last && last.role === role) {
      last.content = `${last.content}\n${turn.content}`;
      continue;
    }
    messages.push({ role, content: turn.content });
  }
  if (messages[0]?.role === "assistant") {
    messages.unshift({ role: "user", content: "I called the business and nobody answered." });
  }
  return messages;
}

function highlightSlots(
  slots: Slot[],
  text: string,
  history: ChatTurn[],
  lead: Lead,
  timeZone: string,
): Slot[] {
  const month = requestedMonth(text);
  if (month !== null) {
    const monthSlots = slots.filter((slot) => slotInMonth(slot, month, timeZone));
    if (monthSlots.length > 0) return spreadAcrossDays(monthSlots, timeZone, [], 4);
  }
  if (asksAboutNextWeek(text)) {
    const nextWeek = slots.filter((slot) => slotInNextWeek(slot, timeZone));
    if (nextWeek.length > 0) return spreadAcrossDays(nextWeek, timeZone, [], 4);
  }
  if (asksForOtherDays(text)) {
    const exclude = lastOfferedIds(history, slots, lead.offeredSlotIds);
    return spreadAcrossDays(slots, timeZone, exclude, 4);
  }
  const request = parseDayRequest(text);
  if (request && request.hour === null && (request.weekday !== null || request.dayOffset !== null || request.window)) {
    const daySlots = slots.filter((slot) => slotMatchesDay(slot, request, timeZone)).slice(0, 3);
    if (daySlots.length > 0) return daySlots;
  }
  return spreadAcrossDays(slots, timeZone, [], 4);
}

function repairRestrictedReply(reply: string, highlighted: Slot[]): string {
  if (!/only book tomorrow|can only book|can't book|cannot book|cant book next week|can't book a specific/i.test(reply)) {
    return reply;
  }
  const lines = highlighted.slice(0, 3).map((slot, index) => `${index + 1}) ${slot.label}`).join("\n");
  if (!lines) return "What day works best? I can book any open time in the next two weeks.";
  return `These times are open:\n${lines}\nReply with 1, 2, or 3.`;
}

function timeMentionCount(reply: string): number {
  const withMinutes = reply.match(/\b\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?\b/gi) ?? [];
  const rest = reply.replace(/\b\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?\b/gi, " ");
  const hourOnly = rest.match(/\b\d{1,2}\s*[ap]\.?m\.?\b/gi) ?? [];
  return withMinutes.length + hourOnly.length;
}

function limitScheduleReply(reply: string, highlighted: Slot[]): string {
  if (timeMentionCount(reply) <= 4 && reply.length <= 300) return reply;
  const samples = highlighted.slice(0, 4);
  if (samples.length === 0) return "What day and time works better? I can book any open time in the next two weeks.";
  const listed = samples.map((slot) => slot.label).join(", ");
  return `I have ${listed}, or tell me a day and time that works better.`;
}

function introducesModelName(text: string): boolean {
  return /\b(?:i(?:'m| am)|this is|it(?:'s| is)|my name is|name(?:'s| is)|me llamo|mi nombre es)\b/i.test(text);
}

function acceptModelName(name: string, text: string, history: ChatTurn[]): boolean {
  if (isReservedLeadName(name) && !isCalendarName(name) && !name.split(/\s+/).some((word) => isCalendarName(word))) return false;
  if (isCalendarName(name) || name.split(/\s+/).some((word) => isCalendarName(word))) {
    return canAcceptCalendarName(name, text, history);
  }
  return true;
}

function buildSystemPrompt(
  business: BusinessProfile,
  lead: Lead,
  slots: Slot[],
  highlighted: Slot[],
  booking: Booking | null,
  customerText: string,
  timeZone: string,
): string {
  const slotLines = slots.map((slot, index) => `${index + 1}) ${slot.label} [id=${slot.id}]`).join("\n");
  const highlightLines = highlighted.map((slot) => `${slot.label} [id=${slot.id}]`).join("\n");
  const month = requestedMonth(customerText);
  const monthMissing = month !== null && !slots.some((slot) => slotInMonth(slot, month, timeZone));
  const lines = [
    `You text customers for ${business.name}, a ${business.tradeLabel.toLowerCase()} shop. The owner is ${business.owner}.`,
    `Services: ${business.services.join(", ")}. Hours: ${business.hoursLabel}. Time zone: ${timeZone}.`,
    "Write one short text reply. Stay polite with typos, slang, jokes, Spanish, price questions, and off-topic messages.",
    "Reply in the language of the latest customer message.",
    "Offer at most three or four open times, on different days when you can. Use only the slots listed below.",
    "If they reject the offered times, ask which day works and offer other open slots.",
    "If they name an open day and time from the list, book that slot.",
    "If the requested time is not open, say the office was texted with that request and offer other open times.",
    "Do not invent prices, discounts, warranties, or arrival promises. A technician has to see the job.",
    "If they ask whether you are a person, say you help the office by text.",
    "For an active emergency, say the office will call within 5 minutes and ask if this is the best callback number. Set emergency to true.",
    "A month or weekday is a name only when the customer clearly introduces themselves.",
    monthMissing
      ? "The requested month is outside the listed dates. Say the office was texted, and still offer the latest open slots."
      : "If they ask for a date beyond the listed slots, say the office was texted and still offer the latest open slots.",
    "Matching open slots for this request:",
    highlightLines || "(none)",
    "All open slots. Do not paste this whole list into the text:",
    slotLines || "(none)",
    `Lead so far: ${JSON.stringify({
      name: lead.name ?? null,
      issue: lead.issue ?? null,
      location: lead.location ?? null,
      urgency: lead.urgency ?? null,
      slotId: lead.slotId ?? null,
    })}`,
  ];

  if (booking) {
    lines.push(
      `Current booking: ${JSON.stringify({
        name: booking.customerName,
        job: booking.issue,
        address: booking.location,
        time: booking.slotLabel,
      })}`,
      "Do not create a second visit. Answer thanks, price, or identity questions without repeating the booked time unless they ask when it is.",
      "If they want a different listed time, set reschedule to true and slotId to that slot.",
      "If they want to cancel, set cancel to true, confirm the cancellation, and ask if they want another day or time.",
      'Return only JSON: {"reply":"sms text","name":null,"issue":null,"location":null,"urgency":null,"slotId":null,"book":false,"reschedule":false,"cancel":false,"emergency":false}',
    );
  } else {
    lines.push(
      "Collect the job, address, urgency, and name, then offer listed times.",
      "When they choose a listed time and you have the job and address, set book to true and slotId to that slot.",
      'Return only JSON: {"reply":"sms text","name":null,"issue":null,"location":null,"urgency":null,"slotId":null,"book":false,"emergency":false}',
    );
  }

  return lines.join("\n");
}

function parsePayload(content: string): LlmPayload | null {
  try {
    return JSON.parse(content) as LlmPayload;
  } catch {
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]) as LlmPayload;
    } catch {
      return null;
    }
  }
}

function clip(value: string, max: number): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

export function logReply(provider: string, reason: string, model = "", detail = "") {
  const parts = [`[reply] provider=${provider}`, `reason=${reason}`];
  if (model) parts.push(`model=${model}`);
  if (detail) parts.push(`detail=${redactSecrets(detail).slice(0, 240)}`);
  console.info(parts.join(" "));
}

function redactSecrets(value: string): string {
  return value
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}
