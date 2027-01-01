import { defaultLiveBusiness } from "./businesses";
import { getTwilioConfig } from "./config";
import { missedCallSms } from "./live-copy";
import {
  addMessage,
  allowPhoneTraffic,
  getLiveBusiness,
  markCallProcessed,
  upsertConversation,
} from "./live-store";
import { isUsablePhone } from "./phone";
import { sendSms } from "./twilio";

export async function textBackMissedCall(options: {
  callSid: string;
  from: string;
}): Promise<boolean> {
  const from = options.from.trim();
  if (!isUsablePhone(from)) return false;
  const firstTime = await markCallProcessed(options.callSid);
  if (!firstTime) return false;
  if (!(await allowPhoneTraffic(from, "outbound"))) return false;

  const config = getTwilioConfig();
  const conversationId = await upsertConversation(from, config.phoneNumber);
  let businessName = defaultLiveBusiness().name;
  try {
    businessName = (await getLiveBusiness()).name || businessName;
  } catch {
    // Keep the saved default name if the business profile cannot be read.
  }
  const body = missedCallSms(businessName);
  await sendSms(from, body);
  await addMessage(conversationId, "outbound", body);
  return true;
}
