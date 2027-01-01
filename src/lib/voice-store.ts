import { sql } from "./db";
import { readSetting, saveSetting } from "./live-store";
import { VOICE_CALLS_PER_DAY, VOICE_CALLS_PER_PHONE_PER_DAY, voiceCallerExemptFromCaps } from "./voice-limits";

export type VoiceWebhookOutcome =
  | "bad_signature"
  | "no_secret"
  | "verified"
  | "attach_null"
  | "ws_open_failed"
  | "ws_unexpected_response"
  | "joined";

export type VoiceCallLog = {
  id: string;
  callSid: string;
  phone: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  outcome: string;
  booked: boolean;
  language: string | null;
  detail: string | null;
  dialStatus: string | null;
  sipResponseCode: string | null;
  dialBridged: boolean | null;
  sipCallId: string | null;
  xaiCallId: string | null;
};

export async function claimVoiceCallSlot(phone: string): Promise<boolean> {
  if (voiceCallerExemptFromCaps(phone)) return true;
  const phoneCount = await bumpDaily(phone);
  if (phoneCount > VOICE_CALLS_PER_PHONE_PER_DAY) {
    await sql(
      `update voice_daily_usage
       set call_count = greatest(call_count - 1, 0)
       where phone = $1 and day = current_date`,
      [phone],
    );
    return false;
  }

  const total = await sql<{ n: number }>(
    "select coalesce(sum(call_count), 0)::int as n from voice_daily_usage where day = current_date",
  );
  if ((total[0]?.n ?? 0) > VOICE_CALLS_PER_DAY) {
    await sql(
      `update voice_daily_usage
       set call_count = greatest(call_count - 1, 0)
       where phone = $1 and day = current_date`,
      [phone],
    );
    return false;
  }
  return true;
}

export async function startVoiceCall(options: { callSid: string; phone: string }): Promise<string> {
  const id = `vc-${crypto.randomUUID()}`;
  await sql(
    `insert into voice_calls (id, call_sid, phone, outcome)
     values ($1, $2, $3, 'dialing')
     on conflict (call_sid) do nothing`,
    [id, options.callSid, options.phone],
  );
  const rows = await sql<{ id: string }>("select id from voice_calls where call_sid = $1", [options.callSid]);
  return rows[0]?.id ?? id;
}

export async function attachXaiCall(options: {
  xaiCallId: string;
  phone: string;
}): Promise<{ id: string; callSid: string; phone: string } | null> {
  const existing = await sql<{ id: string; call_sid: string; phone: string }>(
    "select id, call_sid, phone from voice_calls where xai_call_id = $1",
    [options.xaiCallId],
  );
  if (existing[0]) {
    return { id: existing[0].id, callSid: existing[0].call_sid, phone: existing[0].phone };
  }

  const pending = await sql<{ id: string; call_sid: string; phone: string }>(
    `select id, call_sid, phone
     from voice_calls
     where xai_call_id is null
       and outcome = 'dialing'
       and started_at > now() - interval '3 minutes'
       and ($1 = '' or phone = $1)
     order by started_at desc
     limit 1`,
    [options.phone],
  );
  const row =
    pending[0] ??
    (
      await sql<{ id: string; call_sid: string; phone: string }>(
        `select id, call_sid, phone
         from voice_calls
         where xai_call_id is null
           and outcome = 'dialing'
           and started_at > now() - interval '3 minutes'
         order by started_at desc
         limit 1`,
      )
    )[0];
  if (!row) return null;

  await sql("update voice_calls set xai_call_id = $2, outcome = 'in_progress' where id = $1 and xai_call_id is null", [
    row.id,
    options.xaiCallId,
  ]);
  return { id: row.id, callSid: row.call_sid, phone: row.phone };
}

export async function markVoiceCall(options: {
  callSid?: string;
  xaiCallId?: string;
  outcome: string;
  booked?: boolean;
  language?: string;
  detail?: string;
  dialStatus?: string;
  sipResponseCode?: string;
  dialBridged?: boolean | null;
  sipCallId?: string;
}): Promise<void> {
  const rows = options.callSid
    ? await sql<{ id: string; started_at: string }>(
        "select id, started_at from voice_calls where call_sid = $1",
        [options.callSid],
      )
    : options.xaiCallId
      ? await sql<{ id: string; started_at: string }>(
          "select id, started_at from voice_calls where xai_call_id = $1",
          [options.xaiCallId],
        )
      : [];
  const row = rows[0];
  if (!row) return;

  const started = new Date(row.started_at).getTime();
  const duration = Number.isFinite(started) ? Math.max(0, Math.round((Date.now() - started) / 1000)) : null;
  await sql(
    `update voice_calls
     set ended_at = coalesce(ended_at, now()),
         duration_seconds = coalesce(duration_seconds, $2),
         outcome = $3,
         booked = booked or $4,
         language = coalesce($5, language),
         detail = coalesce($6, detail),
         dial_status = coalesce($7, dial_status),
         sip_response_code = coalesce($8, sip_response_code),
         dial_bridged = coalesce($9, dial_bridged),
         sip_call_id = coalesce($10, sip_call_id)
     where id = $1`,
    [
      row.id,
      duration,
      options.outcome,
      Boolean(options.booked),
      options.language?.trim() || null,
      options.detail?.trim().slice(0, 240) || null,
      options.dialStatus?.trim().slice(0, 40) || null,
      options.sipResponseCode?.replace(/\D/g, "").slice(0, 3) || null,
      options.dialBridged ?? null,
      options.sipCallId?.trim().slice(0, 120) || null,
    ],
  );
}

export async function readVoiceCall(callSid: string): Promise<VoiceCallLog | null> {
  const rows = await sql<VoiceCallRow>("select * from voice_calls where call_sid = $1", [callSid]);
  return rows[0] ? mapCall(rows[0]) : null;
}

export async function listVoiceCalls(): Promise<VoiceCallLog[]> {
  const rows = await sql<VoiceCallRow>("select * from voice_calls order by started_at desc limit 40");
  return rows.map(mapCall);
}

export async function listOpenXaiCallIds(phone: string, exceptCallSid = ""): Promise<string[]> {
  const normalized = phone.trim();
  if (!normalized) return [];
  const rows = await sql<{ xai_call_id: string }>(
    `select xai_call_id
     from voice_calls
     where phone = $1
       and xai_call_id is not null
       and call_sid <> $2
       and started_at > now() - interval '15 minutes'
     order by started_at desc
     limit 8`,
    [normalized, exceptCallSid.trim()],
  );
  return rows.map((row) => row.xai_call_id).filter(Boolean);
}

export async function recordVoiceWebhookOutcome(options: {
  outcome: VoiceWebhookOutcome;
  xaiCallId?: string;
  phone?: string;
}): Promise<void> {
  const at = new Date().toISOString();
  const entry = {
    at,
    outcome: options.outcome,
    callIdPresent: Boolean(options.xaiCallId?.trim()),
  };
  await saveSetting("xai_sip_last_webhook_result", options.outcome).catch(() => undefined);
  await saveSetting("xai_sip_last_webhook", at).catch(() => undefined);
  const previous = await readSetting("xai_sip_webhook_outcomes").catch(() => "");
  let history: typeof entry[] = [];
  try {
    const parsed = previous ? (JSON.parse(previous) as typeof entry[]) : [];
    if (Array.isArray(parsed)) history = parsed;
  } catch {
    history = [];
  }
  history.unshift(entry);
  await saveSetting("xai_sip_webhook_outcomes", JSON.stringify(history.slice(0, 20))).catch(() => undefined);

  const callId = options.xaiCallId?.trim() ?? "";
  if (!callId) return;
  const existing = await sql<{ id: string }>("select id from voice_calls where xai_call_id = $1", [callId]);
  if (existing[0]) {
    await sql("update voice_calls set detail = $2 where id = $1", [
      existing[0].id,
      `webhook=${options.outcome}`.slice(0, 240),
    ]);
    return;
  }
  if (options.outcome === "attach_null" || options.outcome === "joined" || options.outcome === "ws_open_failed" || options.outcome === "ws_unexpected_response") {
    const phone = options.phone?.trim() || "unknown";
    await sql(
      `insert into voice_calls (id, call_sid, xai_call_id, phone, outcome, detail)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (call_sid) do nothing`,
      [
        `vc-${crypto.randomUUID()}`,
        `xai-${callId}`.slice(0, 80),
        callId,
        phone,
        options.outcome === "joined" ? "in_progress" : "dialing",
        `webhook=${options.outcome}`,
      ],
    );
  }
}

export async function readVoiceWebhookOutcomes(): Promise<{ at: string; outcome: string; callIdPresent: boolean }[]> {
  const raw = await readSetting("xai_sip_webhook_outcomes").catch(() => "");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { at?: string; outcome?: string; callIdPresent?: boolean }[];
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 20).map((item) => ({
      at: item.at ?? "",
      outcome: item.outcome ?? "",
      callIdPresent: Boolean(item.callIdPresent),
    }));
  } catch {
    return [];
  }
}

async function bumpDaily(phone: string): Promise<number> {
  const rows = await sql<{ call_count: number }>(
    `insert into voice_daily_usage (phone, day, call_count)
     values ($1, current_date, 1)
     on conflict (phone, day) do update set call_count = voice_daily_usage.call_count + 1
     returning call_count`,
    [phone],
  );
  return rows[0]?.call_count ?? 1;
}

type VoiceCallRow = {
  id: string;
  call_sid: string;
  phone: string;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
  outcome: string;
  booked: boolean;
  language: string | null;
  detail: string | null;
  dial_status: string | null;
  sip_response_code: string | null;
  dial_bridged: boolean | null;
  sip_call_id: string | null;
  xai_call_id: string | null;
};

function mapCall(row: VoiceCallRow): VoiceCallLog {
  return {
    id: row.id,
    callSid: row.call_sid,
    phone: row.phone,
    startedAt: new Date(row.started_at).toISOString(),
    endedAt: row.ended_at ? new Date(row.ended_at).toISOString() : null,
    durationSeconds: row.duration_seconds,
    outcome: row.outcome,
    booked: Boolean(row.booked),
    language: row.language,
    detail: row.detail,
    dialStatus: row.dial_status,
    sipResponseCode: row.sip_response_code,
    dialBridged: row.dial_bridged,
    sipCallId: row.sip_call_id,
    xaiCallId: row.xai_call_id,
  };
}
