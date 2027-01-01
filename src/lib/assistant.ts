import { getLlmConfig, llmConfigured } from "./config";
import { cleanCustomerReply, customerFallbackReply } from "./customer-reply";
import { asksAboutPrice, canAcceptCalendarName, cleanExtractedName, isCalendarName, isStopMessage, matchSlot, mergeLeadFromText } from "./extract";
import { isMixedLanguage, replyLanguage, replyLooksEnglish, replyLooksSpanish, type ReplyLanguage } from "./language";
import { logReply, runLlmTurn } from "./llm";
import {
  buildOwnerNotification,
  ownerBookingChangeSms,
  ownerCustomTimeSms,
  ownerEmergencySms,
  ownerEmergencyUpdateSms,
} from "./owner-notify";
import { isAffirmative } from "./phone";
import {
  asksAboutNextWeek,
  asksIfBot,
  asksWhenBooked,
  findExactSlot,
  isActiveEmergency,
  mentionsEmergencyCallback,
  lastOfferedIds,
  parseDayRequest,
  rejectsOfferedTimes,
  slotMatchesDay,
  spreadAcrossDays,
} from "./schedule-intent";
import { nextQuestion, runScriptedTurn } from "./scripted";
import { formatSlotLabelEs, generateSlots, zonedParts } from "./slots";
import type { AssistantResult, Booking, BookingAction, BusinessProfile, ChatTurn, Lead, OwnerNotification, Slot } from "./types";

const SLOT_HORIZON = 200;

type TurnResult = Omit<AssistantResult, "ownerNotification"> & { ownerAlert?: string };

export async function continueConversation(options: {
  business: BusinessProfile;
  lead: Lead;
  history: ChatTurn[];
  customerText: string;
  customerPhone: string;
  timeZone: string;
  occupiedStarts?: string[];
  allowLlm?: boolean;
  timeoutMs?: number;
  booking?: Booking | null;
}): Promise<AssistantResult> {
  const slots = generateSlots(options.business, options.timeZone, new Date(), SLOT_HORIZON, options.occupiedStarts ?? []);
  const text = options.customerText.trim().slice(0, 1000);
  const booking = options.booking ?? null;
  const language = replyLanguage(options.history, text);
  const spanish = language === "es";

  if (isStopMessage(text)) {
    logReply("scripted", "stop_keyword");
    return finish(options.business, {
      reply: spanish
        ? "Quedó dado de baja de estos mensajes. Responda START si quiere que la oficina le escriba de nuevo."
        : "You're unsubscribed from these texts. Reply START if you want the office to text you again.",
      lead: options.lead,
      booking: null,
      slots,
      source: "scripted",
      action: "none",
      previousSlotLabel: null,
    }, language);
  }

  const llmWillRun = options.allowLlm !== false && llmConfigured();

  if (!llmWillRun && (isActiveEmergency(text) || options.lead.emergencyAlerted)) {
    const emergency = emergencyTurn(options, text, slots, booking, spanish);
    if (emergency) return finish(options.business, emergency, language);
  }

  if (!llmWillRun && booking && wantsCancelVisit(text)) {
    return finish(options.business, cancelTurn(booking, options.lead, slots, spanish), language);
  }

  if (!llmWillRun) {
    const scheduled = scheduleTurn({
      business: options.business,
      lead: options.lead,
      history: options.history,
      text,
      slots,
      booking,
      customerPhone: options.customerPhone,
      timeZone: options.timeZone,
      spanish,
    });
    if (scheduled) return finish(options.business, scheduled, language);
  }

  if (!llmWillRun && asksIfBot(text)) {
    return finish(options.business, {
      reply: identityReply(spanish, booking),
      lead: options.lead,
      booking,
      slots,
      source: "scripted",
      action: "none",
      previousSlotLabel: null,
    }, language);
  }

  const extracted = booking
    ? mergeBookedLead(options.lead, text, slots, options.history)
    : recoverChosenSlot(mergeLeadFromText(options.lead, text, slots, options.history), options.history, text, slots);

  if (options.allowLlm === false && llmConfigured()) {
    const config = getLlmConfig();
    logReply(config?.provider ?? "scripted", "paid_call_capped", config?.model ?? "");
  }

  if (options.allowLlm !== false && llmConfigured()) {
    const llm = await runLlmTurn({
      business: options.business,
      lead: extracted,
      history: options.history,
      customerText: text,
      slots,
      booking,
      timeZone: options.timeZone,
      timeoutMs: options.timeoutMs,
    });
    if (llm) {
      return finish(
        options.business,
        guardLlmTurn({
          business: options.business,
          lead: llm.lead,
          text,
          history: options.history,
          slots,
          booking,
          customerPhone: options.customerPhone,
          timeZone: options.timeZone,
          spanish,
          reply: llm.reply,
          wantsBook: llm.wantsBook,
          wantsReschedule: llm.wantsReschedule,
          wantsCancel: llm.wantsCancel,
          wantsEmergency: llm.wantsEmergency,
          source: llm.provider === "anthropic" ? "anthropic" : "llm",
        }),
        language,
        text,
      );
    }
  }

  if (llmWillRun && (isActiveEmergency(text) || options.lead.emergencyAlerted)) {
    const emergency = emergencyTurn(options, text, slots, booking, spanish);
    if (emergency) return finish(options.business, emergency, language);
  }

  if (llmWillRun && booking && wantsCancelVisit(text)) {
    return finish(options.business, cancelTurn(booking, options.lead, slots, spanish), language);
  }

  if (llmWillRun) {
    const scheduled = scheduleTurn({
      business: options.business,
      lead: options.lead,
      history: options.history,
      text,
      slots,
      booking,
      customerPhone: options.customerPhone,
      timeZone: options.timeZone,
      spanish,
    });
    if (scheduled) return finish(options.business, scheduled, language);
  }

  if (booking) {
    return finish(
      options.business,
      bookedTurn({
        business: options.business,
        booking,
        lead: extracted,
        text,
        history: options.history,
        slots,
        customerPhone: options.customerPhone,
        timeZone: options.timeZone,
        spanish,
        reply: "",
        wantsReschedule: false,
        wantsCancel: false,
        source: "scripted",
      }),
      language,
    );
  }

  const scripted = runScriptedTurn({
    business: options.business,
    lead: extracted,
    customerText: text,
    history: options.history,
    slots,
    customerPhone: options.customerPhone,
    spanish,
  });
  if (!llmConfigured()) logReply("scripted", "no_model_key");
  else logReply("scripted", "model_fallback");
  return finish(options.business, {
    ...scripted,
    reply: safeReply(scripted.reply, language),
    slots,
    source: "scripted",
    action: scripted.booking ? "book" : "none",
    previousSlotLabel: null,
  }, language);
}

function emergencyTurn(
  options: {
    lead: Lead;
    customerPhone: string;
    history: ChatTurn[];
  },
  text: string,
  slots: Slot[],
  booking: Booking | null,
  spanish: boolean,
  claudeEmergency = false,
): TurnResult | null {
  const active = isActiveEmergency(text) || claudeEmergency;
  const lead = mergeLeadFromText(options.lead, text, slots, options.history);
  const detail = [lead.name, lead.location].filter(Boolean).join("|");
  if (!active && !options.lead.emergencyAlerted) return null;
  if (!active && options.lead.emergencyAlerted && detail && detail !== (options.lead.emergencyDetail ?? "")) {
    return {
      reply: spanish
        ? "Gracias. Ya le pasé su nombre y dirección a la oficina para que le llamen."
        : "Thank you. I passed your name and address to the office so they can call you.",
      lead: { ...lead, emergencyAlerted: true, emergencyDetail: detail },
      booking,
      slots,
      source: "scripted",
      action: "none",
      previousSlotLabel: null,
      ownerAlert: ownerEmergencyUpdateSms(options.customerPhone, lead.name ?? "", lead.location ?? ""),
    };
  }
  if (!active) return null;
  if (options.lead.emergencyAlerted) {
    return {
      reply: emergencyReply(spanish),
      lead: { ...lead, emergencyAlerted: true, emergencyDetail: options.lead.emergencyDetail },
      booking,
      slots,
      source: "scripted",
      action: "none",
      previousSlotLabel: null,
    };
  }
  return {
    reply: emergencyReply(spanish),
    lead: { ...lead, emergencyAlerted: true, emergencyDetail: detail },
    booking,
    slots,
    source: "scripted",
    action: "none",
    previousSlotLabel: null,
    ownerAlert: ownerEmergencySms(options.customerPhone, text),
  };
}

function emergencyReply(spanish: boolean): string {
  return spanish
    ? "Eso suena a una emergencia. ¿Este es el mejor número para llamarle? Estamos avisando a la oficina de inmediato para que le llamen en los próximos 5 minutos. Si puede compartir su nombre y dirección, se los paso enseguida."
    : "That sounds like an emergency — is this the best number to call you back at? We're notifying the office immediately to give you a call within the next 5 minutes. If you can share your name and address too, we'll pass that right over.";
}

function scheduleTurn(options: {
  business: BusinessProfile;
  lead: Lead;
  history: ChatTurn[];
  text: string;
  slots: Slot[];
  booking: Booking | null;
  customerPhone: string;
  timeZone: string;
  spanish: boolean;
}): TurnResult | null {
  const lead = mergeLeadFromText(options.lead, options.text, options.slots, options.history);
  const rejected = rejectsOfferedTimes(options.text);
  if (rejected) {
    const exclude = lastOfferedIds(options.history, options.slots, options.lead.offeredSlotIds);
    const spread = spreadAcrossDays(options.slots, options.timeZone, exclude, 3);
    return offerTimes(spread, lead, options.booking, options.slots, options.spanish, "spread");
  }
  if (asksAboutNextWeek(options.text)) {
    const spread = spreadAcrossDays(options.slots, options.timeZone, [], 3);
    return offerTimes(spread, lead, options.booking, options.slots, options.spanish, "spread");
  }

  const request = parseDayRequest(options.text);

  if (request?.hour !== null && request) {
    const exact = findExactSlot(options.slots, request, options.timeZone);
    if (exact) {
      const nextLead = { ...lead, slotId: exact.id, offeredSlotIds: [exact.id] };
      if (options.booking) {
        if (exact.startIso === options.booking.slotStartIso) return null;
        return rescheduleTo(options.booking, nextLead, exact, options.customerPhone, options.slots, options.spanish, "scripted", options.timeZone);
      }
      if (nextLead.issue && nextLead.location && nextLead.name) {
        const booked = runScriptedTurn({
          business: options.business,
          lead: { ...nextLead, urgency: nextLead.urgency || "Not specified" },
          customerText: options.text,
          history: options.history,
          slots: options.slots,
          customerPhone: options.customerPhone,
          spanish: options.spanish,
        });
        if (booked.booking) {
          return { ...booked, slots: options.slots, source: "scripted", action: "book", previousSlotLabel: null };
        }
      }
      const follow = nextQuestion(options.business, nextLead, options.slots, options.spanish);
      return {
        reply: options.spanish
          ? `Puedo reservar ${exact.label}. ${follow.reply}`
          : `I can hold ${exact.label}. ${follow.reply}`,
        lead: follow.lead,
        booking: null,
        slots: options.slots,
        source: "scripted",
        action: "none",
        previousSlotLabel: null,
      };
    }
    if (lead.customTimeAlerted === request.raw) return null;
    return {
      reply: options.spanish
        ? "Ese horario no lo puedo reservar automáticamente. Ya le avisé a la oficina con el día y la hora que pidió."
        : "I can't book that exact time automatically. I already texted the office with the day and time you asked for.",
      lead: { ...lead, customTimeAlerted: request.raw },
      booking: options.booking,
      slots: options.slots,
      source: "scripted",
      action: "none",
      previousSlotLabel: null,
      ownerAlert: ownerCustomTimeSms(options.customerPhone, request.raw, lead),
    };
  }

  if (request && (request.weekday !== null || request.dayOffset !== null || request.window)) {
    const daySlots = options.slots.filter((slot) => slotMatchesDay(slot, request, options.timeZone)).slice(0, 3);
    if (daySlots.length === 0) {
      return {
        reply: options.spanish
          ? "No tengo horarios abiertos ese día. ¿Qué otro día le funciona mejor?"
          : "I don't have an open time that day. What other day works best for you?",
        lead,
        booking: options.booking,
        slots: options.slots,
        source: "scripted",
        action: "none",
        previousSlotLabel: null,
      };
    }
    return offerTimes(daySlots, lead, options.booking, options.slots, options.spanish, "day");
  }

  return null;
}

function offerTimes(
  offer: Slot[],
  lead: Lead,
  booking: Booking | null,
  slots: Slot[],
  spanish: boolean,
  kind: "day" | "spread",
): TurnResult {
  const lines = offer
    .map((slot, index) => `${index + 1}) ${spanish ? formatSlotLabelEs(new Date(slot.startIso), "America/New_York") : slot.label}`)
    .join("\n");
  const reply = spanish
    ? kind === "spread"
      ? `¿Qué día le funciona mejor? También puedo reservar uno de estos horarios en días distintos:\n${lines}\nResponda con 1, 2 o 3.`
      : `Estos horarios están abiertos ese día:\n${lines}\nResponda con 1, 2 o 3.`
    : kind === "spread"
      ? `What day works best for you? I can also hold one of these times on different days:\n${lines}\nReply with 1, 2, or 3.`
      : `These times are open that day:\n${lines}\nReply with 1, 2, or 3.`;
  return {
    reply: offer.length ? reply : spanish ? "¿Qué día le funciona mejor?" : "What day works best for you?",
    lead: { ...lead, slotId: undefined, offeredSlotIds: offer.map((slot) => slot.id) },
    booking,
    slots,
    source: "scripted",
    action: "none",
    previousSlotLabel: null,
  };
}

function rescheduleTo(
  booking: Booking,
  lead: Lead,
  slot: Slot,
  customerPhone: string,
  slots: Slot[],
  spanish: boolean,
  source: AssistantResult["source"] = "scripted",
  timeZone = "America/New_York",
): TurnResult {
  const when = spanish ? formatSlotLabelEs(new Date(slot.startIso), timeZone) : slot.label;
  return {
    reply: spanish ? `Listo, cambié la visita a ${when}.` : `Done. I moved the visit to ${slot.label}.`,
    lead: { ...lead, slotId: slot.id },
    booking: bookingFromLead(booking, lead, slot, customerPhone),
    slots,
    source,
    action: "reschedule",
    previousSlotLabel: booking.slotLabel,
  };
}

function cancelTurn(
  booking: Booking,
  lead: Lead,
  slots: Slot[],
  spanish: boolean,
): TurnResult {
  return {
    reply: spanish
      ? `Listo, cancelé la visita de ${booking.slotLabel}. ¿Le gustaría agendar otro día u horario?`
      : `You're all set. I cancelled the visit for ${booking.slotLabel}. Would you like to schedule a different day or time instead?`,
    lead: { ...lead, slotId: undefined, offeredSlotIds: undefined },
    booking: null,
    slots,
    source: "scripted",
    action: "cancel",
    previousSlotLabel: booking.slotLabel,
  };
}

function identityReply(spanish: boolean, booking: Booking | null): string {
  void booking;
  return spanish
    ? "Soy un asistente automático que ayuda a la oficina por mensaje. Puedo tomar los datos del trabajo y agendar la visita."
    : "I'm an automated text assistant that helps the office by text. I can take the job details and book the visit.";
}

function bookedTurn(options: {
  business: BusinessProfile;
  booking: Booking;
  lead: Lead;
  text: string;
  history: ChatTurn[];
  slots: Slot[];
  customerPhone: string;
  timeZone: string;
  spanish: boolean;
  reply: string;
  wantsReschedule: boolean;
  wantsCancel: boolean;
  source: AssistantResult["source"];
}): TurnResult {
  const offered = options.slots.slice(0, 3);
  const lead: Lead = {
    ...options.lead,
    name: options.lead.name || options.booking.customerName,
    issue: options.lead.issue || options.booking.issue,
    location: options.lead.location || options.booking.location,
    urgency: options.lead.urgency || options.booking.urgency,
    offeredSlotIds: options.lead.offeredSlotIds?.length ? options.lead.offeredSlotIds : offered.map((slot) => slot.id),
  };

  if (options.wantsCancel && wantsCancelVisit(options.text)) {
    return cancelTurn(options.booking, lead, options.slots, options.spanish);
  }

  const request = parseDayRequest(options.text);
  const exact = request?.hour !== null && request ? findExactSlot(options.slots, request, options.timeZone) : null;
  const picked = exact ?? requestedSlot(options.text, options.history, options.slots);
  const chosen =
    picked ??
    (options.wantsReschedule && lead.slotId ? options.slots.find((slot) => slot.id === lead.slotId) ?? null : null);
  if (chosen && chosen.startIso !== options.booking.slotStartIso && (Boolean(exact) || customerPickedTime(options.text, options.history))) {
    return rescheduleTo(options.booking, lead, chosen, options.customerPhone, options.slots, options.spanish, options.source, options.timeZone);
  }

  const detailsChanged =
    mentioned(options.text, lead.name, options.booking.customerName) ||
    mentioned(options.text, lead.issue, options.booking.issue) ||
    mentioned(options.text, lead.location, options.booking.location);
  if (detailsChanged) {
    const slot = options.slots.find((item) => item.startIso === options.booking.slotStartIso);
    const nextBooking = bookingFromLead(
      options.booking,
      lead,
      slot ?? {
        id: options.booking.id,
        label: options.booking.slotLabel,
        startIso: options.booking.slotStartIso,
      },
      options.customerPhone,
    );
    return {
      reply: options.spanish ? "Actualicé los detalles de la visita." : "I updated the visit details.",
      lead,
      booking: nextBooking,
      slots: options.slots,
      source: options.source,
      action: "update",
      previousSlotLabel: options.booking.slotLabel,
    };
  }

  const fallback = bookedFallback(options.booking, options.text, offered, options.spanish, options.reply);
  const reply = asksWhenBooked(options.text) ? fallback : quietBookedNote(options.booking, options.text, fallback, options.spanish);
  return {
    reply,
    lead: { ...lead, slotId: undefined },
    booking: options.booking,
    slots: options.slots,
    source: options.source,
    action: "none",
    previousSlotLabel: null,
  };
}

function quietBookedNote(booking: Booking, text: string, reply: string, spanish: boolean): string {
  const repeats =
    repeatsBooking(reply) ||
    /\bsigue reservada\b/i.test(reply) ||
    reply.includes(booking.slotLabel) ||
    (booking.location && reply.toLowerCase().includes(booking.location.toLowerCase()));
  if (!repeats) return reply;
  if (/\b(thank you|thanks|gracias)\b/i.test(text)) {
    return spanish ? "Con gusto. ¿En qué más le ayudo?" : "You're welcome. What else can I help with?";
  }
  return spanish
    ? "Gracias, ya le pasé esa nota al técnico."
    : "Thanks, I passed that note to the technician.";
}

function guardLlmTurn(options: {
  business: BusinessProfile;
  lead: Lead;
  text: string;
  history: ChatTurn[];
  slots: Slot[];
  booking: Booking | null;
  customerPhone: string;
  timeZone: string;
  spanish: boolean;
  reply: string;
  wantsBook: boolean;
  wantsReschedule: boolean;
  wantsCancel: boolean;
  wantsEmergency: boolean;
  source: AssistantResult["source"];
}): TurnResult {
  const lead = options.booking
    ? mergeBookedLead(options.lead, options.text, options.slots, options.history)
    : recoverChosenSlot(mergeLeadFromText(options.lead, options.text, options.slots, options.history), options.history, options.text, options.slots);
  if (lead.name) {
    const cleaned = cleanExtractedName(lead.name);
    if (cleaned) lead.name = cleaned;
    else delete lead.name;
  }
  if (lead.name && isCalendarName(lead.name) && !canAcceptCalendarName(lead.name, options.text, options.history)) {
    if (options.lead.name) lead.name = options.lead.name;
    else delete lead.name;
  }
  let reply = safeReply(options.reply, options.spanish ? "es" : "en", options.text);
  if (asksIfBot(options.text)) {
    const languageOk = options.spanish ? replyLooksSpanish(reply) : replyLooksEnglish(reply);
    if (!languageOk) reply = identityReply(options.spanish, options.booking);
  }

  const mildRequest = /\b(small slow drip|not cooling|quote for a new roof|cotizaci[oó]n)\b/i.test(options.text);
  const claudeEmergency =
    !mildRequest &&
    (options.wantsEmergency ||
      (mentionsEmergencyCallback(reply) && /\b(water|agua|leak|gotera|gas|fire|fuego|chispas?|sparks?|urgente|urgent|emergency|emergencia)\b/i.test(options.text)));
  if (isActiveEmergency(options.text) || options.lead.emergencyAlerted || claudeEmergency) {
    const emergency = emergencyTurn(
      { lead: { ...options.lead, emergencyAlerted: options.lead.emergencyAlerted }, customerPhone: options.customerPhone, history: options.history },
      options.text,
      options.slots,
      options.booking,
      options.spanish,
      claudeEmergency,
    );
    if (emergency) {
      const claudeOk = options.spanish
        ? /5 minutos/i.test(reply) && /n[uú]mero|llamar/i.test(reply)
        : /5 minutes/i.test(reply) && /best number|call you|callback/i.test(reply);
      return { ...emergency, reply: claudeOk ? reply : emergency.reply, source: options.source };
    }
  }

  if (options.booking && (options.wantsCancel || wantsCancelVisit(options.text))) {
    const cancelled = cancelTurn(options.booking, lead, options.slots, options.spanish);
    const cleanedReply = reply.replace(/\bdel hoy\b/gi, "de hoy");
    const asksAgain = options.spanish
      ? /otro d[ií]a u hor(?:a|ario)/i.test(cleanedReply)
      : /different day|another day|another time|different time/i.test(cleanedReply);
    const naturalSpanish = !options.spanish || (!/\bdel hoy\b/i.test(cleanedReply) && /otro d[ií]a u horario/i.test(cleanedReply));
    return { ...cancelled, reply: asksAgain && naturalSpanish ? cleanedReply : cancelled.reply, source: options.source };
  }

  if (options.booking) {
    return bookedTurn({
      business: options.business,
      booking: options.booking,
      lead,
      text: options.text,
      history: options.history,
      slots: options.slots,
      customerPhone: options.customerPhone,
      timeZone: options.timeZone,
      spanish: options.spanish,
      reply,
      wantsReschedule: options.wantsReschedule,
      wantsCancel: options.wantsCancel,
      source: options.source,
    });
  }

  const numbered = numberedChoice(options.text, lead, options.history, options.slots);
  if (numbered && lead.issue && lead.location) {
    const booked = runScriptedTurn({
      business: options.business,
      lead: { ...lead, slotId: numbered.id, offeredSlotIds: [numbered.id], urgency: lead.urgency || "Not specified" },
      customerText: options.text,
      history: options.history,
      slots: options.slots,
      customerPhone: options.customerPhone,
      spanish: options.spanish,
    });
    if (booked.booking) {
      return {
        ...booked,
        reply: booked.reply,
        slots: options.slots,
        source: options.source,
        action: "book",
        previousSlotLabel: null,
      };
    }
  }

  const request = parseDayRequest(options.text);
  const exact = request?.hour !== null && request ? findExactSlot(options.slots, request, options.timeZone) : null;
  if (exact && lead.issue && lead.location) {
    const booked = runScriptedTurn({
      business: options.business,
      lead: { ...lead, slotId: exact.id, offeredSlotIds: [exact.id], urgency: lead.urgency || "Not specified" },
      customerText: options.text,
      history: options.history,
      slots: options.slots,
      customerPhone: options.customerPhone,
      spanish: options.spanish,
    });
    if (booked.booking) {
      return {
        ...booked,
        reply: reply.includes(exact.label) ? reply : booked.reply,
        slots: options.slots,
        source: options.source,
        action: "book",
        previousSlotLabel: null,
      };
    }
  }

  if (request?.hour !== null && request && !exact && lead.customTimeAlerted !== request.raw) {
    return {
      reply: options.spanish
        ? "Ese horario no está abierto. Ya le avisé a la oficina con el día y la hora que pidió."
        : "That time isn't open. I already texted the office with the day and time you asked for.",
      lead: { ...lead, customTimeAlerted: request.raw },
      booking: null,
      slots: options.slots,
      source: options.source,
      action: "none",
      previousSlotLabel: null,
      ownerAlert: ownerCustomTimeSms(options.customerPhone, request.raw, lead),
    };
  }

  const bookLead = exact ? { ...lead, slotId: exact.id } : lead;
  if (readyToBook(bookLead) && (options.wantsBook || Boolean(exact))) {
    const scripted = runScriptedTurn({
      business: options.business,
      lead: bookLead,
      customerText: options.text,
      history: options.history,
      slots: options.slots,
      customerPhone: options.customerPhone,
      spanish: options.spanish,
    });
    if (scripted.booking) {
      return {
        ...scripted,
        reply: reply.includes(scripted.booking.slotLabel) ? reply : scripted.reply,
        slots: options.slots,
        source: options.source,
        action: "book",
        previousSlotLabel: null,
      };
    }
  }

  if (rejectsOfferedTimes(options.text)) {
    const offeredDays = new Set(
      options.slots
        .filter((slot) => reply.includes(slot.label))
        .map((slot) => {
          const parts = zonedParts(new Date(slot.startIso), options.timeZone);
          return `${parts.year}-${parts.month}-${parts.day}`;
        }),
    );
    const asksDay = options.spanish ? /qu[eé] d[ií]a/i.test(reply) : /what day works best/i.test(reply);
    const apologized = /sorry.{0,40}(those|these) times|disculp.{0,40}(esos|estos) horarios/i.test(reply);
    const offeredBefore = historyOfferedTimes(options.history) || Boolean(options.lead.offeredSlotIds?.length);
    if (!asksDay || offeredDays.size < 3 || (apologized && !offeredBefore)) {
      const exclude = lastOfferedIds(options.history, options.slots, options.lead.offeredSlotIds);
      const spread = spreadAcrossDays(options.slots, options.timeZone, exclude, 3);
      const offered = offerTimes(spread, lead, options.booking, options.slots, options.spanish, "spread");
      return { ...offered, source: options.source };
    }
  }

  const dayOffer = dayWindowSlots(options.text, options.slots, options.timeZone);
  if (dayOffer) {
    const numberedReply = numberedOffer(dayOffer, options.spanish);
    return {
      reply: numberedReply,
      lead: { ...lead, slotId: undefined, offeredSlotIds: dayOffer.map((slot) => slot.id) },
      booking: null,
      slots: options.slots,
      source: options.source,
      action: "none",
      previousSlotLabel: null,
    };
  }

  const mentionedOffer = slotsInReplyOrder(reply, options.slots);
  if (mentionedOffer.length >= 2 && mentionedOffer.length <= 4 && !/\b1\)/.test(reply)) {
    reply = numberedOffer(mentionedOffer.slice(0, 3), options.spanish);
    lead.offeredSlotIds = mentionedOffer.slice(0, 3).map((slot) => slot.id);
  } else if (mentionedOffer.length > 0) {
    lead.offeredSlotIds = mentionedOffer.map((slot) => slot.id);
  }

  if (timeMentionCount(reply) > 4 || reply.length > 300) {
    const samples = spreadAcrossDays(options.slots, options.timeZone, [], 3);
    const listed = samples.map((slot) => slot.label).join(", ");
    reply = options.spanish
      ? `Tengo ${listed}, o dígame un día y hora que le funcione mejor.`
      : `I have ${listed}, or tell me a day and time that works better.`;
  }

  if (/pass (it|that|this) along|i(?:'ll| will) pass|se lo paso|le paso el/i.test(reply)) {
    const request = parseDayRequest(options.text)?.raw || options.text.trim();
    return {
      reply: options.spanish
        ? "Ese horario no está abierto. Ya le avisé a la oficina con el día y la hora que pidió."
        : "That time isn't open. I already texted the office with the day and time you asked for.",
      lead: { ...lead, customTimeAlerted: request },
      booking: null,
      slots: options.slots,
      source: options.source,
      action: "none",
      previousSlotLabel: null,
      ownerAlert: ownerCustomTimeSms(options.customerPhone, request, lead),
    };
  }

  return {
    reply,
    lead,
    booking: null,
    slots: options.slots,
    source: options.source,
    action: "none",
    previousSlotLabel: null,
  };
}

function bookedFallback(booking: Booking, text: string, slots: Slot[], spanish: boolean, modelReply: string): string {
  if (asksWhenBooked(text)) {
    return spanish ? `Su visita está agendada para ${booking.slotLabel}.` : `Your visit is booked for ${booking.slotLabel}.`;
  }
  if (modelReply && !repeatsBooking(modelReply) && !/\$\s*\d/.test(modelReply)) return modelReply;
  if (asksAboutPrice(text)) {
    return spanish
      ? "No puedo dar un precio por mensaje. El técnico tiene que ver el trabajo primero."
      : "I can't quote a price by text. The technician needs to see the job first.";
  }
  if (/\b(thank you|thanks|gracias)\b/i.test(text)) {
    return spanish ? "Con gusto. ¿En qué más le ayudo?" : "You're welcome. What else can I help with?";
  }
  if (/\b(gate code|dog|perro|patio|note|código|codigo)\b/i.test(text) || /\b\d{3,6}\b/.test(text)) {
    return spanish
      ? "Gracias, ya anoté ese detalle para la visita."
      : "Thanks, I noted that detail for the visit.";
  }
  if (/^(ok|okay|sounds good|si|sí)\b/i.test(text.trim())) {
    return spanish ? "Perfecto. Aquí estoy si necesita algo más." : "Sounds good. I'm here if you need anything else.";
  }
  if (/\b(new details|change|reschedule|another time|different time|sooner)\b/i.test(text)) {
    const lines = slots.map((slot, index) => `${index + 1}) ${slot.label}`).join("\n");
    if (!lines) {
      return spanish
        ? "¿Qué quiere cambiar? ¿Qué día le funciona mejor?"
        : "What would you like to change? What day works best for you?";
    }
    return spanish
      ? `¿Qué quiere cambiar? Puedo mover la visita a uno de estos horarios:\n${lines}`
      : `What would you like to change? I can move the visit to one of these times:\n${lines}`;
  }
  if (modelReply && !repeatsBooking(modelReply)) return modelReply;
  return spanish ? "¿En qué más le ayudo?" : "What else can I help with?";
}

function repeatsBooking(reply: string): boolean {
  return /\b(still booked|still set|sigue reservada|sigue confirmada|sigue para|see you)\b/i.test(reply);
}

function bookingFromLead(current: Booking, lead: Lead, slot: Slot, customerPhone: string): Booking {
  const customerName = lead.name || current.customerName;
  const issue = lead.issue || current.issue;
  const location = lead.location || current.location;
  return {
    ...current,
    customerName,
    customerPhone,
    issue,
    location,
    urgency: lead.urgency || current.urgency,
    slotLabel: slot.label,
    slotStartIso: slot.startIso,
    summary: `${customerName} · ${issue} · ${slot.label}`,
  };
}

function mergeBookedLead(lead: Lead, text: string, slots: Slot[], history: ChatTurn[]): Lead {
  const next = mergeLeadFromText({ ...lead, slotId: undefined }, text, slots, history);
  const picked = requestedSlot(text, history, slots);
  return {
    ...next,
    slotId: picked?.id,
    offeredSlotIds: lead.offeredSlotIds?.length ? lead.offeredSlotIds : slots.slice(0, 3).map((slot) => slot.id),
  };
}

function requestedSlot(text: string, history: ChatTurn[], slots: Slot[]): Slot | null {
  const offered = slotsMentioned(history, slots);
  const numbered = /^(?:option\s*)?[1-3](?:\b|[.)])/.test(text.trim()) || /\b(?:first|second|third|1st|2nd|3rd)\b/i.test(text);
  const choices = offered.length > 0 ? offered : slots.slice(0, 3);
  if (numbered) return matchSlot(text, choices, choices.map((slot) => slot.id));
  return matchSlot(text, slots, slots.map((slot) => slot.id));
}

function slotsMentioned(history: ChatTurn[], slots: Slot[]): Slot[] {
  const lastAssistant = [...history].reverse().find((turn) => turn.role === "assistant")?.text ?? "";
  if (!/\b1\)/.test(lastAssistant) || !/\b2\)/.test(lastAssistant)) return [];
  return slotsInReplyOrder(lastAssistant, slots);
}

function slotsInReplyOrder(reply: string, slots: Slot[]): Slot[] {
  return slots
    .filter((slot) => reply.toLowerCase().includes(slot.label.toLowerCase()))
    .sort((left, right) => reply.toLowerCase().indexOf(left.label.toLowerCase()) - reply.toLowerCase().indexOf(right.label.toLowerCase()));
}

function numberedOffer(offer: Slot[], spanish: boolean): string {
  const lines = offer
    .map((slot, index) => `${index + 1}) ${spanish ? formatSlotLabelEs(new Date(slot.startIso), "America/New_York") : slot.label}`)
    .join(" ");
  return spanish
    ? `Estos horarios están abiertos: ${lines}. Responda con 1, 2 o 3.`
    : `These times are open: ${lines}. Reply with 1, 2, or 3.`;
}

function dayWindowSlots(text: string, slots: Slot[], timeZone: string): Slot[] | null {
  const request = parseDayRequest(text);
  if (!request || request.hour !== null) return null;
  if (request.weekday === null && request.dayOffset === null && !request.window) return null;
  if (/\b(cancel|cancelar)\b/i.test(text)) return null;
  if (text.trim().split(/\s+/).length > 8) return null;
  const matched = slots.filter((slot) => slotMatchesDay(slot, request, timeZone)).slice(0, 3);
  return matched.length > 0 ? matched : null;
}

function numberedChoice(text: string, lead: Lead, history: ChatTurn[], slots: Slot[]): Slot | null {
  if (!/^(?:option\s*)?[1-3](?:\b|[.)])\s*$/i.test(text.trim())) return null;
  const fromLead = (lead.offeredSlotIds ?? [])
    .map((id) => slots.find((slot) => slot.id === id))
    .filter((slot): slot is Slot => Boolean(slot));
  const choices = fromLead.length > 0 ? fromLead : slotsMentioned(history, slots);
  if (choices.length === 0) return null;
  return matchSlot(text, choices, choices.map((slot) => slot.id));
}

function mentioned(text: string, next: string | undefined, current: string): boolean {
  if (!changed(next, current) || !next) return false;
  return text.toLowerCase().includes(next.toLowerCase());
}

function historyOfferedTimes(history: ChatTurn[]): boolean {
  const lastAssistant = [...history].reverse().find((turn) => turn.role === "assistant")?.text ?? "";
  return /\b1\)/.test(lastAssistant) && /\b2\)/.test(lastAssistant);
}

function customerPickedTime(text: string, history: ChatTurn[]): boolean {
  if (/^(?:option\s*)?[1-3](?:\b|[.)])/.test(text.trim()) && historyOfferedTimes(history)) return true;
  return /\b(\d{1,2}(:\d{2})?\s*(am|pm)|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|lunes|martes|miercoles|miércoles|jueves|viernes)\b/i.test(text);
}

function timeMentionCount(reply: string): number {
  const withMinutes = reply.match(/\b\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?\b/gi) ?? [];
  const rest = reply.replace(/\b\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?\b/gi, " ");
  const hourOnly = rest.match(/\b\d{1,2}\s*[ap]\.?m\.?\b/gi) ?? [];
  return withMinutes.length + hourOnly.length;
}

function wantsCancelVisit(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (/\b(don't|do not|dont|not)\b.{0,24}\bcancel/.test(value)) return false;
  return /\b(cancel|cancellation|call it off|call off|cancelar|cancelaci[oó]n)\b/.test(value);
}

function changed(next: string | undefined, current: string): boolean {
  return Boolean(next && next.trim() && next.trim() !== current.trim());
}

function safeReply(reply: string, language: ReplyLanguage, customerText = ""): string {
  const cleaned = cleanCustomerReply(reply);
  if (!cleaned) return language === "es" ? spanishFallback() : customerFallbackReply();
  if (isMixedLanguage(customerText)) return cleaned;
  if (language === "es" && replyLooksEnglish(cleaned) && !replyLooksSpanish(cleaned)) return spanishFallback();
  if (language === "en" && replyLooksSpanish(cleaned) && !replyLooksEnglish(cleaned)) return customerFallbackReply();
  return cleaned;
}

function spanishFallback(): string {
  return "Gracias por el mensaje. ¿Qué está pasando en la propiedad, y cuál es la dirección o el vecindario?";
}

function finish(
  business: BusinessProfile,
  result: TurnResult,
  language: ReplyLanguage,
  customerText = "",
): AssistantResult {
  const ownerNotification: OwnerNotification | null = result.ownerAlert
    ? { ownerName: business.owner.trim() || "the owner", text: result.ownerAlert }
    : result.action === "book" && result.booking
      ? buildOwnerNotification(business, result.booking)
      : result.action === "reschedule" && result.booking
        ? {
            ownerName: business.owner.trim() || "the owner",
            text: ownerBookingChangeSms(result.booking, result.previousSlotLabel ?? ""),
          }
        : null;
  return {
    reply: safeReply(result.reply, language, customerText),
    lead: result.lead,
    booking: result.booking,
    slots: result.slots,
    source: result.source,
    action: result.action,
    previousSlotLabel: result.previousSlotLabel,
    ownerNotification,
  };
}

function readyToBook(lead: Lead): boolean {
  return Boolean(lead.slotId && lead.issue && lead.location);
}

function recoverChosenSlot(lead: Lead, history: ChatTurn[], text: string, slots: Slot[]): Lead {
  const next = { ...lead };
  if (!next.offeredSlotIds?.length && next.name && next.issue && next.location) {
    next.offeredSlotIds = slots.slice(0, 3).map((slot) => slot.id);
  }
  if (next.slotId || !isAffirmative(text)) return next;
  for (const turn of [...history].reverse()) {
    if (turn.role !== "customer") continue;
    const slot = matchSlot(turn.text, slots, next.offeredSlotIds);
    if (slot) {
      next.slotId = slot.id;
      break;
    }
  }
  return next;
}

export type { BookingAction };
