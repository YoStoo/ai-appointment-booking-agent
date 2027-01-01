import { continueConversation } from "@/lib/assistant";
import { customerFallbackReply } from "@/lib/customer-reply";
import { sanitizeBusiness } from "@/lib/businesses";
import { sampleOccupiedStarts } from "@/lib/calendar";
import { anthropicKeyPresent, logClaude } from "@/lib/anthropic";
import {
  allowDemoDailyMessage,
  DEMO_DAILY_LIMIT_REPLY,
  DEMO_GLOBAL_LIMIT_REPLY,
  DEMO_MAX_MESSAGE_LENGTH,
  demoVisitorCookie,
  readDemoVisitorId,
} from "@/lib/demo-chat-limit";
import { demoSuiteAuthorized } from "@/lib/demo-suite-auth";
import { allowDemoChat, allowDemoSuiteCall, allowPaidDemoCall, clientRateKey } from "@/lib/rate-limit";
import { llmConfigured } from "@/lib/config";
import { recordLlmTrace } from "@/lib/llm-trace";
import type { Booking, ChatTurn, Lead } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const clientKey = clientRateKey(request);
  const visitor = readDemoVisitorId(request);
  const suiteRun = demoSuiteAuthorized(request);
  if (suiteRun && !allowDemoSuiteCall()) {
    return withVisitor(friendlyReply("The demo test suite hit its hourly limit. Try again later."), visitor);
  }
  if (!suiteRun && !allowDemoChat(clientKey)) {
    return withVisitor(friendlyReply(), visitor);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withVisitor(friendlyReply(), visitor);
  }

  if (!body || typeof body !== "object") {
    return withVisitor(friendlyReply(), visitor);
  }

  const raw = body as Record<string, unknown>;
  const customerText = typeof raw.message === "string" ? raw.message.trim() : "";
  if (!customerText) {
    return withVisitor(friendlyReply(), visitor);
  }
  if (customerText.length > DEMO_MAX_MESSAGE_LENGTH) {
    return withVisitor(friendlyReply("Please keep demo messages under 500 characters."), visitor);
  }

  if (!suiteRun) {
    const daily = await allowDemoDailyMessage({ visitorId: visitor.visitorId, ip: clientKey });
    if (!daily.allowed) {
      return withVisitor(
        Response.json(
          { reply: daily.reason === "global" ? DEMO_GLOBAL_LIMIT_REPLY : DEMO_DAILY_LIMIT_REPLY, source: "scripted" },
          { headers: { "cache-control": "no-store" } },
        ),
        visitor,
      );
    }
  }

  const history = Array.isArray(raw.history) ? sanitizeHistory(raw.history) : [];
  if (history.length > 24) {
    return withVisitor(friendlyReply("This chat is long enough for the demo. Tap Reset to start again."), visitor);
  }

  logClaude(`chat anthropic_key_present=${anthropicKeyPresent()} secret_name=ANTHROPIC_API_KEY`);
  const business = sanitizeBusiness(raw.business);
  const timeZone = typeof raw.timeZone === "string" ? raw.timeZone.slice(0, 60) : "America/New_York";
  const allowLlm = llmConfigured() ? suiteRun || allowPaidDemoCall(clientKey) : false;
  if (!allowLlm) {
    recordLlmTrace({
      allowLlm,
      provider: "scripted",
      reason: llmConfigured() ? "paid_call_capped" : "no_model_key",
      detail: "",
      elapsedMs: 0,
    });
  }
  const result = await continueConversation({
    business,
    lead: sanitizeLead(raw.lead),
    history,
    customerText,
    customerPhone: "(555) 019-4431",
    timeZone,
    occupiedStarts: sampleOccupiedStarts(business, timeZone),
    allowLlm,
    booking: sanitizeBooking(raw.booking),
  });

  return withVisitor(Response.json(result, { headers: { "cache-control": "no-store" } }), visitor);
}

function withVisitor(response: Response, visitor: { visitorId: string; issued: boolean }): Response {
  if (visitor.issued) response.headers.append("set-cookie", demoVisitorCookie(visitor.visitorId));
  return response;
}

function friendlyReply(reply = customerFallbackReply()) {
  return Response.json(
    {
      reply,
      lead: {},
      booking: null,
      ownerNotification: null,
      slots: [],
      source: "scripted",
    },
    { headers: { "cache-control": "no-store" } },
  );
}

function sanitizeHistory(value: unknown[]): ChatTurn[] {
  return value
    .slice(-24)
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      const role = row.role === "assistant" ? "assistant" : row.role === "customer" ? "customer" : null;
      const text = typeof row.text === "string" ? row.text.trim().slice(0, 400) : "";
      if (!role || !text) return null;
      return { role, text };
    })
    .filter((item): item is ChatTurn => item !== null);
}

function sanitizeLead(value: unknown): Lead {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const lead: Lead = {};
  if (typeof raw.name === "string") lead.name = raw.name.slice(0, 40);
  if (typeof raw.issue === "string") lead.issue = raw.issue.slice(0, 180);
  if (typeof raw.location === "string") lead.location = raw.location.slice(0, 80);
  if (typeof raw.urgency === "string") lead.urgency = raw.urgency.slice(0, 80);
  if (typeof raw.slotId === "string") lead.slotId = raw.slotId.slice(0, 20);
  if (Array.isArray(raw.offeredSlotIds)) {
    lead.offeredSlotIds = raw.offeredSlotIds
      .filter((item): item is string => typeof item === "string")
      .slice(0, 12);
  }
  if (raw.emergencyAlerted === true) lead.emergencyAlerted = true;
  if (typeof raw.emergencyDetail === "string") lead.emergencyDetail = raw.emergencyDetail.slice(0, 120);
  if (typeof raw.customTimeAlerted === "string") lead.customTimeAlerted = raw.customTimeAlerted.slice(0, 180);
  return lead;
}

function sanitizeBooking(value: unknown): Booking | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.slotStartIso !== "string" || typeof raw.slotLabel !== "string") return null;
  return {
    id: raw.id.slice(0, 40),
    customerName: typeof raw.customerName === "string" ? raw.customerName.slice(0, 40) : "Caller",
    customerPhone: typeof raw.customerPhone === "string" ? raw.customerPhone.slice(0, 30) : "",
    issue: typeof raw.issue === "string" ? raw.issue.slice(0, 180) : "Service request",
    location: typeof raw.location === "string" ? raw.location.slice(0, 80) : "",
    urgency: typeof raw.urgency === "string" ? raw.urgency.slice(0, 80) : "",
    slotLabel: raw.slotLabel.slice(0, 60),
    slotStartIso: raw.slotStartIso.slice(0, 40),
    summary: typeof raw.summary === "string" ? raw.summary.slice(0, 180) : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt.slice(0, 40) : new Date().toISOString(),
  };
}
