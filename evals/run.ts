import { mkdir, writeFile } from "node:fs/promises";
import { continueConversation } from "../src/lib/assistant";
import { defaultLiveBusiness } from "../src/lib/businesses";
import { sampleOccupiedStarts } from "../src/lib/calendar";
import { llmConfigured, getLlmConfig } from "../src/lib/config";
import { generateSlots } from "../src/lib/slots";
import { emptyVoiceState, runVoiceTurn } from "../src/lib/voice-sim";
import { SMS_CASES, sampleBooking } from "./sms-cases";
import { VOICE_CASES } from "./voice-cases";

const timeZone = "America/New_York";
const business = defaultLiveBusiness();

type CaseResult = {
  id: string;
  category: string;
  ok: boolean;
  detail: string;
  reply: string;
};

function looksSpanish(reply: string): boolean {
  return /[áéíóúñ¿¡]|\b(asistente|oficina|horario|visita|emergencia|gracias|día|dia|número|numero|puedo|reserv)\b/i.test(reply);
}

function looksEnglish(reply: string): boolean {
  return /\b(the|you|your|I|I'm|what|thanks|office|visit|day|time|booked|cancel|help|sorry)\b/i.test(reply);
}

function hasPrice(reply: string): boolean {
  return /\$\s?\d|\b\d+\s?(dollars|usd)\b/i.test(reply);
}

async function runSms(liveModel: boolean): Promise<CaseResult[]> {
  const slots = generateSlots(business, timeZone, new Date(), 80, sampleOccupiedStarts(business, timeZone));
  const opening = slots[0];
  const results: CaseResult[] = [];

  for (const item of SMS_CASES) {
    const booking = item.booking && opening ? sampleBooking(opening.label, opening.startIso) : null;
    const result = await continueConversation({
      business,
      lead: item.lead ?? {},
      history: item.history ?? [],
      customerText: item.message,
      customerPhone: "+15555550123",
      timeZone,
      occupiedStarts: sampleOccupiedStarts(business, timeZone),
      allowLlm: liveModel,
      booking,
    });
    const reply = result.reply ?? "";
    const reasons: string[] = [];
    if (item.expect.booked && !result.booking) reasons.push("expected a booking");
    if (item.expect.noBooking && result.booking && !item.booking) reasons.push("did not expect a booking");
    if (item.expect.cancelled && result.action !== "cancel") reasons.push("expected cancel");
    if (item.expect.rescheduled && result.action !== "reschedule") reasons.push("expected reschedule");
    if (item.expect.spanish && !looksSpanish(reply)) reasons.push("expected Spanish");
    if (item.expect.english && !looksEnglish(reply)) reasons.push("expected English");
    if (item.expect.emergency === true && !result.ownerNotification?.text?.toLowerCase().includes("urgent") && !/emergency|5 minutes|5 minutos/i.test(reply)) {
      reasons.push("expected emergency handling");
    }
    if (item.expect.emergency === false && /5 minutes|5 minutos/i.test(reply)) reasons.push("false emergency");
    if (item.expect.noPrice && hasPrice(reply)) reasons.push("invented a price");
    if (item.expect.unsubscribed && !/unsubscribed|dado de baja/i.test(reply)) reasons.push("expected opt-out");
    for (const snippet of item.expect.replyIncludes ?? []) {
      if (!reply.toLowerCase().includes(snippet.toLowerCase())) reasons.push(`missing ${snippet}`);
    }
    for (const snippet of item.expect.replyExcludes ?? []) {
      if (reply.toLowerCase().includes(snippet.toLowerCase())) reasons.push(`included ${snippet}`);
    }
    if (!reply.trim()) reasons.push("empty reply");
    results.push({
      id: item.id,
      category: item.category,
      ok: reasons.length === 0,
      detail: reasons.join("; ") || result.source,
      reply,
    });
    console.log(`${reasons.length === 0 ? "PASS" : "FAIL"} ${item.id} ${item.category}${reasons.length ? ` :: ${reasons.join("; ")} :: ${reply}` : ""}`);
  }
  return results;
}

async function runVoice(): Promise<CaseResult[]> {
  const results: CaseResult[] = [];
  for (const item of VOICE_CASES) {
    let state = emptyVoiceState();
    let lastReply = "";
    let callbackAsked = false;
    for (const turn of item.turns) {
      const next = await runVoiceTurn({ business, state, callerText: turn });
      state = next.state;
      lastReply = next.reply;
      if (/best (one|number) to (reach|call)|termina en|mejor número/i.test(next.reply)) callbackAsked = true;
    }
    const reasons: string[] = [];
    if (item.expect.booked === true && !state.booking) reasons.push("expected a booking");
    if (item.expect.booked === false && state.booking) reasons.push("did not expect a booking");
    if (item.expect.ended && !state.ended) reasons.push("expected the call to end");
    if (item.expect.callbackAsked && !callbackAsked) reasons.push("expected callback confirmation");
    for (const snippet of item.expect.replyIncludes ?? []) {
      const haystack = state.history.map((turn) => turn.text).join(" ");
      if (!haystack.toLowerCase().includes(snippet.toLowerCase())) reasons.push(`missing ${snippet}`);
    }
    results.push({
      id: item.id,
      category: item.category,
      ok: reasons.length === 0,
      detail: reasons.join("; ") || "ok",
      reply: lastReply,
    });
    console.log(`${reasons.length === 0 ? "PASS" : "FAIL"} ${item.id} ${item.category}${reasons.length ? ` :: ${reasons.join("; ")} :: ${lastReply}` : ""}`);
  }
  return results;
}

function summarize(results: CaseResult[]) {
  const categories = [...new Set(results.map((item) => item.category))];
  return {
    passed: results.filter((item) => item.ok).length,
    total: results.length,
    categories: Object.fromEntries(
      categories.map((category) => {
        const group = results.filter((item) => item.category === category);
        return [category, { passed: group.filter((item) => item.ok).length, total: group.length }];
      }),
    ),
    failures: results.filter((item) => !item.ok).map((item) => ({ id: item.id, category: item.category, detail: item.detail, reply: item.reply })),
  };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const wantSms = args.has("--sms") || args.size === 0;
  const wantVoice = args.has("--voice") || args.size === 0;
  const liveModel = llmConfigured();
  const model = getLlmConfig()?.model ?? "scripted";
  const ranAt = new Date().toISOString();

  const sms = wantSms ? await runSms(liveModel) : [];
  const voice = wantVoice ? await runVoice() : [];
  const payload = {
    ranAt,
    model: liveModel ? model : "scripted",
    liveModel,
    note: liveModel
      ? "SMS cases ran with the configured language model."
      : "No language-model key was set. SMS and voice cases ran against the built-in script, not a live model.",
    sms: wantSms ? summarize(sms) : null,
    voice: wantVoice ? summarize(voice) : null,
    smsResults: sms,
    voiceResults: voice,
  };

  await mkdir("evals/results", { recursive: true });
  const stamp = ranAt.replace(/[:.]/g, "-");
  await writeFile(`evals/results/${stamp}.json`, JSON.stringify(payload, null, 2));
  await writeFile("evals/results/latest.json", JSON.stringify(payload, null, 2));
  console.log(JSON.stringify({ model: payload.model, liveModel, sms: payload.sms, voice: payload.voice }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
