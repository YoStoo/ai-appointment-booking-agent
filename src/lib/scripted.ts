import { asksAboutPrice, mergeLeadFromText } from "./extract";
import { formatSlotLabelEs } from "./slots";
import type { Booking, BusinessProfile, ChatTurn, Lead, Slot } from "./types";

export function runScriptedTurn(options: {
  business: BusinessProfile;
  lead: Lead;
  customerText: string;
  history: ChatTurn[];
  slots: Slot[];
  customerPhone: string;
  spanish?: boolean;
}): { reply: string; lead: Lead; booking: Booking | null } {
  const { business, customerText, slots, customerPhone } = options;
  const spanish = Boolean(options.spanish);
  const lead = mergeLeadFromText(options.lead, customerText, slots, options.history);

  if (asksAboutPrice(customerText) && !lead.slotId) {
    const follow = nextQuestion(business, lead, slots, spanish);
    const price = spanish
      ? "No puedo dar un precio por mensaje. El técnico tiene que ver el trabajo primero."
      : "I can't quote a price by text. The technician needs to see the job first.";
    return {
      reply: `${price} ${follow.reply}`,
      lead: follow.lead,
      booking: null,
    };
  }

  if (lead.slotId && lead.issue && lead.location) {
    return confirmBooking(business, lead, slots, customerPhone, spanish);
  }

  const next = nextQuestion(business, lead, slots, spanish);
  return { reply: next.reply, lead: next.lead, booking: null };
}

export function nextQuestion(
  business: BusinessProfile,
  lead: Lead,
  slots: Slot[],
  spanish = false,
): { reply: string; lead: Lead } {
  if (!lead.issue) {
    return {
      reply: spanish
        ? "Gracias por escribir. ¿Qué está pasando en la propiedad? Una descripción corta es suficiente."
        : "Thanks for writing back. What's going on at the property? A short description is enough.",
      lead,
    };
  }
  if (!lead.location) {
    return {
      reply: spanish
        ? `Entendido. ¿Cuál es la ${business.areaHint === "street address or neighborhood" ? "dirección o el vecindario" : business.areaHint} del trabajo?`
        : `Got it. What's the ${business.areaHint} for the job?`,
      lead,
    };
  }
  if (!lead.urgency) {
    return {
      reply: spanish
        ? "Gracias. ¿Qué tan urgente es? ¿Está pasando ahora mismo, o puede esperar un día o dos?"
        : "Thanks. How urgent is this — is it happening right now, or can it wait a day or two?",
      lead,
    };
  }
  if (!lead.name) {
    return {
      reply: spanish
        ? "De acuerdo. ¿Qué nombre pongo en la cita?"
        : "Understood. What's the best name to put on the appointment?",
      lead,
    };
  }

  const offer = slots.slice(0, 3);
  const nextLead = { ...lead, offeredSlotIds: offer.map((slot) => slot.id) };
  if (offer.length === 0) {
    return {
      reply: spanish
        ? `Gracias ${lead.name}. No tengo un horario abierto para ofrecer desde aquí. La oficina le escribe para buscar un horario.`
        : `Thanks ${lead.name}. I don't have an open window to offer from here — the office will text you to find a time.`,
      lead: nextLead,
    };
  }
  const lines = offer
    .map((slot, index) => `${index + 1}) ${spanish ? formatSlotLabelEs(new Date(slot.startIso), "America/New_York") : slot.label}`)
    .join("\n");
  return {
    reply: spanish
      ? `Gracias ${lead.name}. Puedo reservar uno de estos horarios:\n${lines}\nResponda con 1, 2 o 3.`
      : `Thanks ${lead.name}. I can hold one of these times:\n${lines}\nReply with 1, 2, or 3.`,
    lead: nextLead,
  };
}

function confirmBooking(
  business: BusinessProfile,
  lead: Lead,
  slots: Slot[],
  customerPhone: string,
  spanish: boolean,
): { reply: string; lead: Lead; booking: Booking | null } {
  const slot = slots.find((item) => item.id === lead.slotId);
  if (!slot) {
    const retry = nextQuestion(business, { ...lead, slotId: undefined }, slots, spanish);
    return {
      reply: spanish ? `Ese horario ya no está disponible. ${retry.reply}` : `That time isn't open anymore. ${retry.reply}`,
      lead: retry.lead,
      booking: null,
    };
  }

  const customerName = lead.name || "Caller";
  const booking: Booking = {
    id: `bk-${Date.now()}`,
    customerName,
    customerPhone,
    issue: lead.issue || "Service request",
    location: lead.location || "Address to confirm",
    urgency: lead.urgency || "Not specified",
    slotLabel: slot.label,
    slotStartIso: slot.startIso,
    summary: `${customerName} · ${lead.issue || "Service request"} · ${slot.label}`,
    createdAt: new Date().toISOString(),
  };

  return {
    reply: spanish
      ? `Quedó agendado para ${formatSlotLabelEs(new Date(slot.startIso), "America/New_York")}. ${business.name} ya tiene los detalles. Si algo cambia, responda a este mensaje.`
      : `You're booked for ${slot.label}. ${business.name} has the details and will see this on the schedule. If anything changes, just text this number.`,
    lead,
    booking,
  };
}
