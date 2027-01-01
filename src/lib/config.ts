import { readAnthropicKey } from "./anthropic";
import { configuredPublicAppUrl } from "./public-app-url";

function read(name: string): string {
  if (name === "ANTHROPIC_API_KEY") return readAnthropicKey();
  return process.env[name]?.trim() ?? "";
}

/** Portfolio default: simulator only. Live texts and calls stay off unless the operator opts in. */
export function portfolioMode(): boolean {
  const flag = read("PORTFOLIO_MODE").toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off") return false;
  return true;
}

export function liveModeEnabled(): boolean {
  return !portfolioMode() && twilioConfigured();
}

export function twilioConfigured(): boolean {
  if (portfolioMode()) return false;
  return Boolean(read("TWILIO_ACCOUNT_SID") && read("TWILIO_AUTH_TOKEN") && read("TWILIO_PHONE_NUMBER"));
}

export function llmConfigured(): boolean {
  return Boolean(
    read("ANTHROPIC_API_KEY") || read("XAI_API_KEY") || read("OPENAI_API_KEY") || read("GEMINI_API_KEY"),
  );
}

export function dashboardTokenConfigured(): boolean {
  return Boolean(read("DASHBOARD_ACCESS_TOKEN"));
}

export function testPhoneConfigured(): boolean {
  return Boolean(read("TEST_PHONE_NUMBER"));
}

export function getTestPhoneNumber(): string {
  return read("TEST_PHONE_NUMBER");
}

export function getTwilioConfig() {
  return {
    accountSid: read("TWILIO_ACCOUNT_SID"),
    authToken: read("TWILIO_AUTH_TOKEN"),
    phoneNumber: read("TWILIO_PHONE_NUMBER"),
    messagingServiceSid: read("TWILIO_MESSAGING_SERVICE_SID"),
    phoneSid: read("TWILIO_PHONE_SID"),
    forwardTo: "",
    webhookBaseUrl: configuredPublicAppUrl(),
  };
}

export function parseOwnerPhones(value: string): string[] {
  const seen = new Set<string>();
  const phones: string[] = [];
  for (const part of value.split(",")) {
    const phone = part.trim();
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    phones.push(phone);
  }
  return phones;
}

export function getOwnerPhones(): string[] {
  return parseOwnerPhones(read("OWNER_PHONE"));
}

export function getOwnerPhone(): string {
  return getOwnerPhones()[0] ?? "";
}

export function ownerAlertRecipients(_customerPhone = ""): string[] {
  void _customerPhone;
  return getOwnerPhones();
}

export function getLlmConfig() {
  const anthropic = read("ANTHROPIC_API_KEY");
  if (anthropic) {
    return {
      provider: "anthropic" as const,
      apiKey: anthropic,
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-haiku-5-5",
    };
  }
  const xai = read("XAI_API_KEY");
  if (xai) {
    return {
      provider: "openai" as const,
      apiKey: xai,
      baseUrl: read("LLM_BASE_URL") || "https://api.x.ai/v1",
      model: read("LLM_MODEL") || "grok-3-mini",
    };
  }
  const openai = read("OPENAI_API_KEY");
  if (openai) {
    return {
      provider: "openai" as const,
      apiKey: openai,
      baseUrl: read("OPENAI_BASE_URL") || read("LLM_BASE_URL") || "https://api.openai.com/v1",
      model: read("LLM_MODEL") || "gpt-4o-mini",
    };
  }
  const gemini = read("GEMINI_API_KEY");
  if (gemini) {
    return {
      provider: "openai" as const,
      apiKey: gemini,
      baseUrl: read("LLM_BASE_URL") || "https://generativelanguage.googleapis.com/v1beta/openai",
      model: read("LLM_MODEL") || "gemini-2.0-flash",
    };
  }
  return null;
}

export function getDashboardToken(): string {
  return read("DASHBOARD_ACCESS_TOKEN");
}
