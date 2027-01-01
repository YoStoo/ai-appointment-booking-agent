export type TradeId = "roofing" | "plumbing" | "hvac" | "electrical";

export type DayHours = { start: number; end: number } | null;

export type WeekSchedule = {
  sun: DayHours;
  mon: DayHours;
  tue: DayHours;
  wed: DayHours;
  thu: DayHours;
  fri: DayHours;
  sat: DayHours;
};

export type BusinessProfile = {
  id: string;
  trade: TradeId;
  tradeLabel: string;
  name: string;
  owner: string;
  phoneLabel: string;
  services: string[];
  hoursLabel: string;
  schedule: WeekSchedule;
  autoText: string;
  areaHint: string;
};

export type Lead = {
  name?: string;
  issue?: string;
  location?: string;
  urgency?: string;
  slotId?: string;
  offeredSlotIds?: string[];
  askedPrice?: boolean;
  emergencyAlerted?: boolean;
  emergencyDetail?: string;
  customTimeAlerted?: string;
};

export type Slot = {
  id: string;
  label: string;
  startIso: string;
};

export type ChatTurn = {
  role: "customer" | "assistant";
  text: string;
};

export type Booking = {
  id: string;
  customerName: string;
  customerPhone: string;
  issue: string;
  location: string;
  urgency: string;
  slotLabel: string;
  slotStartIso: string;
  summary: string;
  createdAt: string;
  isTest?: boolean;
};

export type OwnerNotification = {
  ownerName: string;
  text: string;
};

export type BookingAction = "none" | "book" | "reschedule" | "update" | "cancel";

export type AssistantResult = {
  reply: string;
  lead: Lead;
  booking: Booking | null;
  ownerNotification: OwnerNotification | null;
  slots: Slot[];
  source: "llm" | "anthropic" | "scripted";
  action: BookingAction;
  previousSlotLabel: string | null;
};
