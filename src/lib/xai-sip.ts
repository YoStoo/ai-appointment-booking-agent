/** Portfolio stub. Live voice registration stays off. No SIP trunk details ship in this repo. */

export function xaiApiKey(): string {
  return "";
}

export function voiceAgentConfigured(): boolean {
  return false;
}

export async function resolveVoicePublicBase(): Promise<string> {
  return "";
}

export async function readWebhookSecret(): Promise<string> {
  return "";
}

export async function reregisterSipAfterBadSignature(): Promise<void> {
  return;
}

export async function hangupXaiCall(callId: string): Promise<void> {
  void callId;
}

export function sipDialUri(phoneNumber: string): string {
  void phoneNumber;
  return "";
}

export async function readReadySipRegistration(): Promise<null> {
  return null;
}

export async function ensureVerifiedSipRegistration(): Promise<null> {
  return null;
}

export function sipUsernameOk(value: string): boolean {
  void value;
  return false;
}

export function sipPasswordOk(value: string): boolean {
  void value;
  return false;
}
