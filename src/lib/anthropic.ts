const ANTHROPIC_BASE = "https://api.anthropic.com/v1";
export const ANTHROPIC_VERSION = "2026-10-21";
export const PREFERRED_HAIKU = "claude-haiku-5-5";

const PREFERRED_MODELS = [
  "claude-haiku-5-5",
  "claude-haiku-4-5",
  "claude-haiku-4-5-20251001",
  "claude-sonnet-5-6",
  "claude-sonnet-5-5",
];

type AuthStyle = "bearer" | "api-key";

type ModelInfo = {
  id?: string;
  lifecycle?: string;
  line?: string | null;
};

type ResolvedModel = {
  model: string;
  listed: boolean;
  haikuListed: boolean;
  listError: string;
};

const cache = globalThis as unknown as {
  anthropicAuth?: AuthStyle;
  anthropicModel?: ResolvedModel;
};

export function anthropicKeyPresent(): boolean {
  return readAnthropicKey() !== "";
}

export function readAnthropicKey(): string {
  let value = (process.env.ANTHROPIC_API_KEY ?? "").replace(/^\uFEFF/, "").trim();
  if (
    (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
    (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
  ) {
    value = value.slice(1, -1).trim();
  }
  if (/^bearer\s+/i.test(value)) value = value.replace(/^bearer\s+/i, "").trim();
  if (value.startsWith("ANTHROPIC_API_KEY=")) value = value.slice("ANTHROPIC_API_KEY=".length).trim();
  return value.replace(/\s+/g, "");
}

export function anthropicKeyShape() {
  const key = readAnthropicKey();
  return {
    present: key !== "",
    length: key.length,
    anthropicPrefix: key.startsWith("sk-ant-"),
  };
}

export async function resolveAnthropicModel(apiKey: string, signal?: AbortSignal): Promise<ResolvedModel> {
  if (cache.anthropicModel) return cache.anthropicModel;
  const listed = await listActiveModels(apiKey, signal);
  if (!listed.ok) {
    const fallback = {
      model: PREFERRED_HAIKU,
      listed: false,
      haikuListed: false,
      listError: listed.detail,
    };
    logClaude(`model_list_failed detail=${fallback.listError}`);
    cache.anthropicModel = fallback;
    return fallback;
  }
  const ids = listed.models.map((model) => model.id).filter((id): id is string => Boolean(id));
  const haikuListed = ids.includes(PREFERRED_HAIKU);
  const preferred = PREFERRED_MODELS.find((id) => ids.includes(id));
  const haiku = listed.models.find((model) => model.line === "haiku" && model.id)?.id;
  const sonnet = listed.models.find((model) => model.line === "sonnet" && model.id)?.id;
  const model = preferred || haiku || sonnet || PREFERRED_HAIKU;
  const resolved = {
    model,
    listed: true,
    haikuListed,
    listError: "",
  };
  cache.anthropicModel = resolved;
  logClaude(
    `model_list haiku_5_5=${haikuListed} chosen=${model} active=${ids.filter((id) => /haiku|sonnet/.test(id)).slice(0, 12).join(",")}`,
  );
  return resolved;
}

export async function createAnthropicMessage(
  apiKey: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ ok: true; text: string; model: string; stopReason: string } | { ok: false; status: number; detail: string }> {
  const preferred: AuthStyle = cache.anthropicAuth ?? (apiKey.startsWith("sk-ant-") ? "api-key" : "bearer");
  const first = await postMessage(apiKey, body, preferred, signal);
  if (first.ok) return first;
  if (first.status !== 401) return first;
  const fallback: AuthStyle = preferred === "api-key" ? "bearer" : "api-key";
  logClaude(`auth_retry style=${fallback} detail=${first.detail}`);
  const retry = await postMessage(apiKey, body, fallback, signal);
  if (retry.ok) {
    cache.anthropicAuth = fallback;
    return retry;
  }
  return {
    ok: false,
    status: retry.status,
    detail: `${preferred}: ${first.detail}; ${fallback}: ${retry.detail}`.slice(0, 240),
  };
}

async function listActiveModels(
  apiKey: string,
  signal?: AbortSignal,
): Promise<{ ok: true; models: ModelInfo[] } | { ok: false; detail: string }> {
  const models: ModelInfo[] = [];
  let after = "";
  for (let page = 0; page < 5; page += 1) {
    const params = new URLSearchParams({ limit: "100" });
    params.append("lifecycle[]", "active");
    if (after) params.set("after_id", after);
    const response = await anthropicFetch(apiKey, `/models?${params.toString()}`, { method: "GET", signal });
    if (!response.ok) {
      return { ok: false, detail: await readErrorDetail(response) };
    }
    const data = (await response.json()) as { data?: ModelInfo[]; has_more?: boolean; last_id?: string | null };
    models.push(...(data.data ?? []));
    if (!data.has_more || !data.last_id) break;
    after = data.last_id;
  }
  return { ok: true, models };
}

async function postMessage(
  apiKey: string,
  body: Record<string, unknown>,
  style: AuthStyle,
  signal?: AbortSignal,
): Promise<{ ok: true; text: string; model: string; stopReason: string } | { ok: false; status: number; detail: string }> {
  const response = await anthropicFetch(apiKey, "/messages", {
    method: "POST",
    style,
    signal,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    return { ok: false, status: response.status, detail: await readErrorDetail(response) };
  }
  cache.anthropicAuth = style;
  const data = (await response.json()) as {
    model?: string;
    stop_reason?: string;
    content?: { type?: string; text?: string }[];
  };
  const text = (data.content ?? [])
    .filter((block) => block.type === "text" && block.text)
    .map((block) => block.text)
    .join("\n")
    .trim();
  return {
    ok: true,
    text,
    model: data.model || String(body.model ?? ""),
    stopReason: data.stop_reason || "",
  };
}

async function anthropicFetch(
  apiKey: string,
  path: string,
  options: { method: string; style?: AuthStyle; signal?: AbortSignal; body?: string },
): Promise<Response> {
  const style = options.style ?? cache.anthropicAuth ?? "bearer";
  const headers: Record<string, string> = {
    "anthropic-version": ANTHROPIC_VERSION,
    "content-type": "application/json",
  };
  if (style === "bearer") headers.authorization = `Bearer ${apiKey}`;
  else headers["x-api-key"] = apiKey;

  const send = (auth: AuthStyle) => {
    const next = { ...headers };
    delete next.authorization;
    delete next["x-api-key"];
    if (auth === "bearer") next.authorization = `Bearer ${apiKey}`;
    else next["x-api-key"] = apiKey;
    return fetch(`${ANTHROPIC_BASE}${path}`, {
      method: options.method,
      headers: next,
      body: options.body,
      signal: options.signal,
    });
  };

  const response = await send(style);
  if (response.status !== 401 || style === "api-key") return response;
  logClaude("auth_retry style=api-key");
  const retry = await send("api-key");
  if (retry.ok) cache.anthropicAuth = "api-key";
  return retry;
}

export async function readErrorDetail(response: Response): Promise<string> {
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

export function logClaude(detail: string) {
  console.info(`[claude] ${redactSecrets(detail).slice(0, 400)}`);
}

export function redactSecrets(value: string): string {
  return value
    .replace(/sk-ant-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
}
