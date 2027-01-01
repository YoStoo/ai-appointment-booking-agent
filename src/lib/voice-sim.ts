import { defaultLiveBusiness } from "./businesses";
import { continueConversation } from "./assistant";
import { callbackConfirmQuestion, receptionistInstructions } from "./voice-prompt";
import { callerSaidGoodbye } from "./voice-prompt";
import { generateSlots } from "./slots";
import { LIVE_TIME_ZONE } from "./live-copy";
import type { Booking, BusinessProfile, ChatTurn, Lead } from "./types";

export type VoiceSimState = {
  history: ChatTurn[];
  lead: Lead;
  booking: Booking | null;
  callbackConfirmed: boolean;
  ended: boolean;
};

export function emptyVoiceState(): VoiceSimState {
  return { history: [], lead: {}, booking: null, callbackConfirmed: false, ended: false };
}

export async function runVoiceTurn(options: {
  business?: BusinessProfile;
  state: VoiceSimState;
  callerText: string;
  callerPhone?: string;
}): Promise<{ reply: string; state: VoiceSimState; source: string }> {
  const business = options.business ?? defaultLiveBusiness();
  const phone = options.callerPhone ?? "+15555550123";
  const text = options.callerText.trim().slice(0, 400);
  const history = [...options.state.history, { role: "customer" as const, text }];

  if (options.state.ended) {
    return { reply: "This call already ended.", state: options.state, source: "scripted" };
  }

  if (callerSaidGoodbye(text) && options.state.booking) {
    const reply = "Thanks for calling. Goodbye.";
    return {
      reply,
      source: "scripted",
      state: {
        ...options.state,
        history: [...history, { role: "assistant", text: reply }],
        ended: true,
      },
    };
  }

  const askedCallback = options.state.history.some((turn) =>
    /best (one|number) to (reach|call)|mejor número|termina en/i.test(turn.text),
  );
  if (askedCallback && /^(yes|yeah|yep|si|sí|ok|okay)\b/i.test(text)) {
    const nextState = { ...options.state, callbackConfirmed: true, history };
    const booked = await continueConversation({
      business,
      lead: nextState.lead,
      history: nextState.history,
      customerText: text,
      customerPhone: phone,
      timeZone: LIVE_TIME_ZONE,
      booking: nextState.booking,
    });
    const reply = booked.booking
      ? booked.reply
      : "Thanks. I have that number. What day and time work for the visit?";
    return {
      reply,
      source: booked.source,
      state: {
        history: [...history, { role: "assistant", text: reply }],
        lead: booked.lead,
        booking: booked.booking,
        callbackConfirmed: true,
        ended: false,
      },
    };
  }

  const result = await continueConversation({
    business,
    lead: options.state.lead,
    history: options.state.history,
    customerText: text,
    customerPhone: phone,
    timeZone: LIVE_TIME_ZONE,
    booking: options.state.booking,
  });

  let reply = result.reply;
  const readyToBook = Boolean(result.lead.issue && result.lead.location && result.lead.name);
  if (readyToBook && !options.state.callbackConfirmed && !result.booking) {
    reply = `${reply} ${callbackConfirmQuestion(phone)}`.replace(/\s+/g, " ").trim();
  }
  if (result.booking && !options.state.callbackConfirmed) {
    reply = callbackConfirmQuestion(phone);
    return {
      reply,
      source: result.source,
      state: {
        history: [...history, { role: "assistant", text: reply }],
        lead: result.lead,
        booking: null,
        callbackConfirmed: false,
        ended: false,
      },
    };
  }

  void receptionistInstructions(business, phone);
  void generateSlots(business, LIVE_TIME_ZONE, new Date(), 8);

  return {
    reply,
    source: result.source,
    state: {
      history: [...history, { role: "assistant", text: reply }],
      lead: result.lead,
      booking: result.booking,
      callbackConfirmed: options.state.callbackConfirmed,
      ended: false,
    },
  };
}
