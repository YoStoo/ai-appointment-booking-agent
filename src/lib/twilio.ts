import twilio from "twilio";
import { getTwilioConfig, twilioConfigured } from "./config";

export function twiml(body: string): Response {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, {
    status: 200,
    headers: { "content-type": "text/xml; charset=utf-8" },
  });
}

export async function readTwilioForm(request: Request): Promise<Record<string, string> | null> {
  if (!twilioConfigured()) return null;
  const config = getTwilioConfig();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return null;
  }
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") params[key] = value;
  }

  const signature = request.headers.get("x-twilio-signature") ?? "";
  if (!signature) return null;
  const urls = await candidateUrls(request, config.webhookBaseUrl);
  const valid = urls.some((url) => twilio.validateRequest(config.authToken, signature, url, params));
  if (!valid) return null;
  if (params.AccountSid && params.AccountSid !== config.accountSid) return null;
  return params;
}

export async function sendSms(to: string, body: string): Promise<void> {
  const config = getTwilioConfig();
  const client = twilio(config.accountSid, config.authToken);
  if (config.messagingServiceSid) {
    await client.messages.create({
      to,
      messagingServiceSid: config.messagingServiceSid,
      body,
    });
    return;
  }
  await client.messages.create({
    to,
    from: config.phoneNumber,
    body,
  });
}

async function candidateUrls(request: Request, configuredBase: string): Promise<string[]> {
  const url = new URL(request.url);
  const path = `${url.pathname}${url.search}`;
  const urls = new Set<string>();
  urls.add(request.url);
  urls.add(url.toString());
  if (configuredBase) urls.add(`${configuredBase.replace(/\/$/, "")}${path}`);

  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
    urls.add(`http://127.0.0.1:${url.port || "3000"}${path}`);
    urls.add(`http://localhost:${url.port || "3000"}${path}`);
  }

  return [...urls];
}
