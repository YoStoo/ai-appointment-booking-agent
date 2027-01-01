import { continueConversation } from "../src/lib/assistant";
import { defaultLiveBusiness, PRESET_BUSINESSES } from "../src/lib/businesses";
import { sampleOccupiedStarts } from "../src/lib/calendar";
import { portfolioMode, twilioConfigured } from "../src/lib/config";
import { isActiveEmergency } from "../src/lib/schedule-intent";
import { generateSlots } from "../src/lib/slots";
import { callbackConfirmQuestion, receptionistInstructions } from "../src/lib/voice-prompt";
import { VOICE_CALLS_PER_DAY, VOICE_MAX_CALL_SECONDS } from "../src/lib/voice-limits";
import { readFileSync } from "node:fs";
import { SMS_CASES } from "../evals/sms-cases";
import { VOICE_CASES } from "../evals/voice-cases";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function main() {
  process.env.PORTFOLIO_MODE = "true";
  assert(portfolioMode(), "portfolio mode defaults on");
  assert(!twilioConfigured(), "Twilio stays off in portfolio mode");
  assert(PRESET_BUSINESSES.length >= 1, "sample businesses exist");
  assert(defaultLiveBusiness().phoneLabel.includes("555"), "sample phone uses 555");
  assert(SMS_CASES.length >= 30 && SMS_CASES.length <= 40, "sms eval count");
  assert(VOICE_CASES.length >= 10, "voice eval count");
  assert(VOICE_MAX_CALL_SECONDS === 360, "call cap");
  assert(VOICE_CALLS_PER_DAY === 40, "daily call cap");
  assert(isActiveEmergency("water pouring through my roof"), "emergency detect");
  assert(!isActiveEmergency("small slow drip"), "non emergency");
  assert(callbackConfirmQuestion("+15555550123").includes("0123"), "callback last four");

  const business = defaultLiveBusiness();
  const slots = generateSlots(business, "America/New_York", new Date(), 20, sampleOccupiedStarts(business, "America/New_York"));
  assert(slots.length > 0, "open slots exist");

  const stop = await continueConversation({
    business,
    lead: {},
    history: [],
    customerText: "STOP",
    customerPhone: "+15555550123",
    timeZone: "America/New_York",
    allowLlm: false,
  });
  assert(/unsubscribed/i.test(stop.reply), "stop keyword");

  const price = await continueConversation({
    business,
    lead: { issue: "Roof leak", location: "412 Oak Street", name: "Alex" },
    history: [],
    customerText: "How much is a new roof?",
    customerPhone: "+15555550123",
    timeZone: "America/New_York",
    allowLlm: false,
  });
  assert(!/\$\s?\d/.test(price.reply), "scripted reply does not invent a price");

  const prompt = receptionistInstructions(business, "+15555550123");
  assert(prompt.includes(business.name), "voice prompt uses sample business");
  assert(!/highstar/i.test(prompt), "voice prompt has no agency name");

  const readme = readFileSync("README.md", "utf8");
  assert(!/[—–]/.test(readme), "README has no em dash or en dash");

  console.log("offline tests passed");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
