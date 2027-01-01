import { sql } from "./db";
import { redactSecrets } from "./anthropic";

export type LlmTrace = {
  anthropicKeyPresent: boolean;
  geminiKeyPresent: boolean;
  allowLlm: boolean | null;
  provider: string;
  reason: string;
  detail: string;
  elapsedMs: number;
  checkedAt: string;
};

const cache = globalThis as unknown as { lastLlmTrace?: LlmTrace };

export function recordLlmTrace(trace: Omit<LlmTrace, "checkedAt" | "anthropicKeyPresent" | "geminiKeyPresent">) {
  const next: LlmTrace = {
    anthropicKeyPresent: (process.env.ANTHROPIC_API_KEY?.trim() ?? "") !== "",
    geminiKeyPresent: (process.env.GEMINI_API_KEY?.trim() ?? "") !== "",
    allowLlm: trace.allowLlm,
    provider: trace.provider,
    reason: trace.reason,
    detail: redactSecrets(trace.detail).slice(0, 240),
    elapsedMs: trace.elapsedMs,
    checkedAt: new Date().toISOString(),
  };
  cache.lastLlmTrace = next;
  void storeTrace(next);
  return next;
}

export async function readLlmTrace(): Promise<LlmTrace | null> {
  if (cache.lastLlmTrace) return cache.lastLlmTrace;
  try {
    const rows = await sql<{ value: string }>("select value from app_settings where key = $1", ["last_llm_trace"]);
    if (rows[0]?.value) return JSON.parse(rows[0].value) as LlmTrace;
  } catch {
    return null;
  }
  return null;
}

async function storeTrace(trace: LlmTrace) {
  try {
    await sql(
      `insert into app_settings (key, value) values ($1, $2)
       on conflict (key) do update set value = excluded.value`,
      ["last_llm_trace", JSON.stringify(trace)],
    );
  } catch {
    // The chat reply still goes out if the diagnostic row cannot be saved.
  }
}
