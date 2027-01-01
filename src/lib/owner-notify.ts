import { ownerAlertRecipients, twilioConfigured } from "./config";
import { voiceCallerExemptFromCaps } from "./voice-limits";
import { sendSms } from "./twilio";
import type { Booking, BusinessProfile, OwnerNotification } from "./types";

export type OwnerSmsSender = (to: string, body: string) => Promise<void>;

const AUTOMATED_TEST_PHONES = new Set([
  "+15555550123",
  "+15555550189",
  ...Array.from({ length: 22 }, (_, index) => `+155555502${String(index + 1).padStart(2, "0")}`),
]);

export function isAutomatedTestPhone(phone: string): boolean {
  return AUTOMATED_TEST_PHONES.has(phone.trim());
}

function mentionsAutomatedTestPhone(body: string): boolean {
  return [...AUTOMATED_TEST_PHONES].some((phone) => body.includes(phone));
}

export function buildOwnerNotification(business: BusinessProfile, booking: Booking): OwnerNotification {
  const ownerName = business.owner.trim() || "the owner";
  const customerName = booking.customerName.trim() || "Caller";
  const issue = booking.issue.trim() || "Service request";
  const area = booking.location.trim() || "Address to confirm";
  const when = booking.slotLabel.trim() || "Time to confirm";
  const phone = booking.customerPhone.trim() || "Number to confirm";
  return {
    ownerName,
    text: `📱 Text to ${ownerName} (owner): Owner alert — New job booked: ${customerName}, ${phone}, ${issue}, ${area}, ${when}.`,
  };
}

export function ownerBookingSms(booking: Booking): string {
  const name = booking.customerName.trim() || "Caller";
  const phone = booking.customerPhone.trim() || "Number to confirm";
  const job = booking.issue.trim() || "Service request";
  const address = booking.location.trim() || "Address to confirm";
  const time = booking.slotLabel.trim() || "Time to confirm";
  const test = booking.isTest || voiceCallerExemptFromCaps(phone) ? " Test booking." : "";
  return `Owner alert — New job booked: ${name}, ${phone}, ${job}, ${address}, ${time}.${test}`;
}

export function ownerVoiceChangeSms(booking: Booking, previousSlotLabel: string, note = ""): string {
  const name = booking.customerName.trim() || "Caller";
  const phone = booking.customerPhone.trim() || "Number to confirm";
  const job = booking.issue.trim() || "Service request";
  const address = booking.location.trim() || "Address to confirm";
  const time = booking.slotLabel.trim() || "Time to confirm";
  const previous = previousSlotLabel.trim() || "the earlier time";
  const test = booking.isTest || voiceCallerExemptFromCaps(phone) ? " Test booking." : "";
  const cleanNote = note.trim().replace(/\.+$/g, "");
  const extra = cleanNote && !job.toLowerCase().includes(cleanNote.toLowerCase()) ? ` Note: ${cleanNote}.` : "";
  if (previous !== time) {
    return `Updated booking — ${name}, ${phone}, ${job}, ${address}, moved from ${previous} to ${time}.${extra}${test}`;
  }
  return `Updated booking — ${name}, ${phone}, ${job}, ${address}, ${time}.${extra}${test}`;
}

export function ownerVoiceNoteSms(booking: Booking, note: string): string {
  const name = booking.customerName.trim() || "Caller";
  const time = booking.slotLabel.trim().replace(/,/g, "").replace(/\s+/g, " ") || "Time to confirm";
  const cleanNote = note.trim().replace(/\.+$/g, "") || "Note to confirm";
  const test = booking.isTest || voiceCallerExemptFromCaps(booking.customerPhone) ? " Test booking." : "";
  return `Note added - ${name}, ${time}: ${cleanNote}.${test}`;
}

export function ownerBookingChangeSms(booking: Booking, previousSlotLabel: string): string {
  const name = booking.customerName.trim() || "Caller";
  const phone = booking.customerPhone.trim() || "Number to confirm";
  const job = booking.issue.trim() || "Service request";
  const address = booking.location.trim() || "Address to confirm";
  const time = booking.slotLabel.trim() || "Time to confirm";
  const previous = previousSlotLabel.trim() || "the earlier time";
  const test = booking.isTest || voiceCallerExemptFromCaps(phone) ? " Test booking." : "";
  if (previous !== time) {
    return `Owner alert — Job updated: ${name}, ${phone}, ${job}, ${address}, moved from ${previous} to ${time}.${test}`;
  }
  return `Owner alert — Job updated: ${name}, ${phone}, ${job}, ${address}, ${time}.${test}`;
}

export function ownerBookingCancelSms(booking: Booking): string {
  const name = booking.customerName.trim() || "Caller";
  const phone = booking.customerPhone.trim() || "Number to confirm";
  const job = booking.issue.trim() || "Service request";
  const address = booking.location.trim() || "Address to confirm";
  const time = booking.slotLabel.trim() || "Time to confirm";
  return `Owner alert — Job cancelled: ${name}, ${phone}, ${job}, ${address}, ${time}.`;
}

export async function notifyOwnerOfBooking(
  _business: BusinessProfile,
  booking: Booking,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  if (isAutomatedTestPhone(booking.customerPhone)) return false;
  return sendOwnerText(ownerBookingSms(booking), "owner booking text failed", send, booking.customerPhone);
}

export async function notifyOwnerOfChange(
  booking: Booking,
  previousSlotLabel: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  if (isAutomatedTestPhone(booking.customerPhone)) return false;
  return sendOwnerText(ownerBookingChangeSms(booking, previousSlotLabel), "owner change text failed", send, booking.customerPhone);
}

export async function notifyOwnerOfVoiceNote(
  booking: Booking,
  note: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  if (isAutomatedTestPhone(booking.customerPhone)) return false;
  return sendOwnerText(ownerVoiceNoteSms(booking, note), "owner note text failed", send, booking.customerPhone);
}

export async function notifyOwnerOfVoiceChange(
  booking: Booking,
  previousSlotLabel: string,
  note = "",
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  if (isAutomatedTestPhone(booking.customerPhone)) return false;
  return sendOwnerText(
    ownerVoiceChangeSms(booking, previousSlotLabel, note),
    "owner change text failed",
    send,
    booking.customerPhone,
  );
}

export async function notifyOwnerOfCancel(booking: Booking, send: OwnerSmsSender = sendSms): Promise<boolean> {
  if (isAutomatedTestPhone(booking.customerPhone)) return false;
  return sendOwnerText(ownerBookingCancelSms(booking), "owner cancel text failed", send, booking.customerPhone);
}

export function ownerEmergencySms(phone: string, message: string): string {
  const number = phone.trim() || "Number to confirm";
  const detail = message.trim().replace(/\s+/g, " ").slice(0, 240) || "Emergency reported.";
  return `URGENT EMERGENCY — ${number}: "${detail}" (Call them back within 5 minutes)`;
}

export function ownerEmergencyUpdateSms(phone: string, name: string, address: string): string {
  const number = phone.trim() || "Number to confirm";
  const who = name.trim() || "Name to confirm";
  const where = address.trim() || "Address to confirm";
  return `URGENT EMERGENCY UPDATE — ${number}: ${who}, ${where}. Call them back within 5 minutes.`;
}

export function ownerCustomTimeSms(
  phone: string,
  request: string,
  lead?: { name?: string; location?: string; issue?: string },
): string {
  const number = phone.trim() || "Number to confirm";
  const detail = request.trim().replace(/\s+/g, " ").slice(0, 180) || "Requested a custom time.";
  const extras = [lead?.name, lead?.location, lead?.issue].map((item) => item?.trim()).filter(Boolean).join(", ");
  return extras
    ? `Owner alert — Custom time request: ${number}: "${detail}" (${extras})`
    : `Owner alert — Custom time request: ${number}: "${detail}"`;
}

export async function notifyOwnerOfEmergency(
  phone: string,
  message: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  return sendOwnerText(ownerEmergencySms(phone, message), "owner emergency text failed", send, phone);
}

export async function notifyOwnerOfEmergencyUpdate(
  phone: string,
  name: string,
  address: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  return sendOwnerText(ownerEmergencyUpdateSms(phone, name, address), "owner emergency update failed", send, phone);
}

export async function notifyOwnerOfCustomTime(
  phone: string,
  request: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  return sendOwnerText(ownerCustomTimeSms(phone, request), "owner custom time text failed", send, phone);
}

export function ownerHandoffSms(name: string, phone: string, summary: string): string {
  const customer = name.trim() || "Caller";
  const number = phone.trim() || "Number to confirm";
  const line = summary.trim() || "Needs a call back.";
  return `Owner alert — Needs a call: ${customer}, ${number}. ${line}`;
}

export async function notifyOwnerAlert(
  body: string,
  send: OwnerSmsSender = sendSms,
  customerPhone = "",
): Promise<boolean> {
  return sendOwnerText(body, "owner alert text failed", send, customerPhone);
}

export async function notifyOwnerOfHandoff(
  name: string,
  phone: string,
  summary: string,
  send: OwnerSmsSender = sendSms,
): Promise<boolean> {
  return sendOwnerText(ownerHandoffSms(name, phone, summary), "owner handoff text failed", send, phone);
}

async function sendOwnerText(
  body: string,
  failure: string,
  send: OwnerSmsSender,
  customerPhone = "",
): Promise<boolean> {
  if (mentionsAutomatedTestPhone(body)) return false;
  if (!twilioConfigured()) return false;
  const caller = customerPhone.trim();
  const recipients = ownerAlertRecipients(caller);
  if (recipients.length === 0) return false;
  let sent = false;
  for (const to of recipients) {
    try {
      await send(to, body);
      sent = true;
    } catch (error) {
      console.error(failure, error instanceof Error ? error.message : "unknown");
    }
  }
  return sent;
}
