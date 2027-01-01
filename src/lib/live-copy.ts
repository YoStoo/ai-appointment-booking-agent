export const LIVE_TIME_ZONE = "America/New_York";
export const DAILY_MESSAGES_PER_PHONE = 30;
export const DAILY_OUTBOUND_CAP = 120;

export function missedCallGreeting(businessName: string): string {
  const name = businessName.trim() || "our office";
  return `Thanks for calling ${name}. Sorry we missed your call. We'll send you a text at this number to help you book. Message and data rates may apply. Reply STOP to opt out.`;
}

export function missedCallSms(businessName: string): string {
  const name = businessName.trim() || "our office";
  return `Hi, this is ${name}. Sorry we missed your call! What can we help you with today? Msg and data rates may apply. Reply STOP to opt out, HELP for help.`;
}

export const VOICE_WEBHOOK_PATH = "/api/twilio/voice";
export const SMS_WEBHOOK_PATH = "/api/twilio/sms";
