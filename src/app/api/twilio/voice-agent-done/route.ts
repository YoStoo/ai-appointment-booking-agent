import { twilioConfigured } from "@/lib/config";
import { releaseTestBookings, saveSetting } from "@/lib/live-store";
import { readTwilioForm, twiml } from "@/lib/twilio";
import { missedCallFallback } from "@/lib/voice-agent";
import { hangupXaiCall } from "@/lib/xai-sip";
import { releaseVoiceCall, releaseVoiceCallsForPhone } from "@/lib/voice-session";
import { markVoiceCall, readVoiceCall } from "@/lib/voice-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FAILED = new Set(["busy", "failed", "no-answer", "canceled"]);

export async function POST(request: Request) {
  if (!twilioConfigured()) return new Response("Twilio is not configured.", { status: 503 });
  const params = await readTwilioForm(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const callSid = params.CallSid ?? "";
  const from = params.From ?? "";
  const dialStatus = (params.DialCallStatus ?? "").trim().slice(0, 40);
  const sipCode = (params.DialSipResponseCode ?? "").replace(/\D/g, "").slice(0, 3);
  const bridgedRaw = (params.DialBridged ?? "").trim().toLowerCase();
  const dialBridged = bridgedRaw === "true" ? true : bridgedRaw === "false" ? false : null;
  const sipCallId = (params.DialSipCallId ?? "").trim().slice(0, 120);
  const dialDetail = [
    `dial=${dialStatus || "unknown"}`,
    `sip=${sipCode || "none"}`,
    dialBridged === null ? "" : `bridged=${dialBridged}`,
  ]
    .filter(Boolean)
    .join(";");
  await saveSetting(
    "voice_last_dial_result",
    JSON.stringify({
      at: new Date().toISOString(),
      dialStatus: dialStatus || null,
      sipResponseCode: sipCode || null,
      dialBridged,
      sipCallId: sipCallId || null,
    }),
  ).catch(() => undefined);

  const call = callSid ? await readVoiceCall(callSid) : null;
  if (call?.xaiCallId) {
    releaseVoiceCall(call.xaiCallId);
    await hangupXaiCall(call.xaiCallId).catch(() => undefined);
  } else if (from) {
    releaseVoiceCallsForPhone(from);
  }
  const handled =
    Boolean(call) &&
    (dialStatus === "completed" || dialStatus === "answered") &&
    call?.outcome !== "dialing" &&
    call?.outcome !== "failed";

  if (FAILED.has(dialStatus) || !handled) {
    if (callSid) {
      await markVoiceCall({
        callSid,
        outcome: call?.booked ? "booked" : "fallback",
        booked: call?.booked,
        detail: dialDetail,
        dialStatus,
        sipResponseCode: sipCode,
        dialBridged,
        sipCallId,
      }).catch(() => undefined);
    }
    if (call?.booked) {
      await releaseTestBookings(from).catch(() => undefined);
      return twiml("<Hangup/>");
    }
    await releaseTestBookings(from).catch(() => undefined);
    return twiml(await missedCallFallback({ callSid, from }));
  }

  if (callSid) {
    await markVoiceCall({
      callSid,
      outcome: call?.booked ? "booked" : call?.outcome || "completed",
      booked: call?.booked,
      detail: dialDetail,
      dialStatus,
      sipResponseCode: sipCode,
      dialBridged,
      sipCallId,
    }).catch(() => undefined);
  }
  await releaseTestBookings(from).catch(() => undefined);
  return twiml("<Hangup/>");
}
