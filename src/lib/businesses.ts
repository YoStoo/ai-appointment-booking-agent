import type { BusinessProfile, WeekSchedule } from "./types";

const weekdayEightToFive: WeekSchedule = {
  sun: null,
  mon: { start: 8, end: 17 },
  tue: { start: 8, end: 17 },
  wed: { start: 8, end: 17 },
  thu: { start: 8, end: 17 },
  fri: { start: 8, end: 17 },
  sat: { start: 9, end: 13 },
};

const weekdaySevenToSix: WeekSchedule = {
  sun: null,
  mon: { start: 7, end: 18 },
  tue: { start: 7, end: 18 },
  wed: { start: 7, end: 18 },
  thu: { start: 7, end: 18 },
  fri: { start: 7, end: 18 },
  sat: { start: 8, end: 14 },
};

export const PRESET_BUSINESSES: BusinessProfile[] = [
  {
    id: "roofing",
    trade: "roofing",
    tradeLabel: "Roofing",
    name: "Harbor Peak Roofing",
    owner: "Mike",
    phoneLabel: "(555) 014-2280",
    services: ["Roof leak repair", "Storm damage", "Roof replacement", "Gutter work"],
    hoursLabel: "Mon-Fri 8am-5pm, Sat 9am-1pm",
    schedule: weekdayEightToFive,
    autoText:
      "Hey, this is Harbor Peak Roofing. Sorry we missed your call! What can we help you with?",
    areaHint: "street address or neighborhood",
  },
  {
    id: "plumbing",
    trade: "plumbing",
    tradeLabel: "Plumbing",
    name: "Clearflow Plumbing",
    owner: "Dana",
    phoneLabel: "(555) 016-4412",
    services: ["Leak repair", "Drain cleaning", "Water heaters", "Fixture installs"],
    hoursLabel: "Mon-Fri 7am-6pm, Sat 8am-2pm",
    schedule: weekdaySevenToSix,
    autoText:
      "Hi, this is Clearflow Plumbing. Sorry we missed your call! What's going on, and how can we help?",
    areaHint: "street address or neighborhood",
  },
  {
    id: "hvac",
    trade: "hvac",
    tradeLabel: "HVAC",
    name: "Northline Heating and Air",
    owner: "Chris",
    phoneLabel: "(555) 013-9077",
    services: ["No heat / no cool", "Furnace repair", "AC repair", "Maintenance visits"],
    hoursLabel: "Mon-Fri 7am-6pm, Sat 8am-2pm",
    schedule: weekdaySevenToSix,
    autoText:
      "Hey, this is Northline Heating and Air. Sorry we missed you! Is this about heating, cooling, or something else?",
    areaHint: "street address or neighborhood",
  },
  {
    id: "electrical",
    trade: "electrical",
    tradeLabel: "Electrical",
    name: "Brightwire Electric",
    owner: "Luis",
    phoneLabel: "(555) 018-3304",
    services: ["Power issues", "Panel upgrades", "Outlet and lighting", "EV chargers"],
    hoursLabel: "Mon-Fri 8am-5pm, Sat 9am-1pm",
    schedule: weekdayEightToFive,
    autoText:
      "Hi, this is Brightwire Electric. Sorry we missed your call! What can we help you with?",
    areaHint: "street address or neighborhood",
  },
];

export function cloneBusiness(profile: BusinessProfile): BusinessProfile {
  return {
    ...profile,
    services: [...profile.services],
    schedule: { ...profile.schedule },
  };
}

export function defaultLiveBusiness(): BusinessProfile {
  return cloneBusiness(PRESET_BUSINESSES[0]);
}

export function sanitizeBusiness(input: unknown): BusinessProfile {
  const fallback = defaultLiveBusiness();
  if (!input || typeof input !== "object") return fallback;
  const raw = input as Record<string, unknown>;
  const preset =
    PRESET_BUSINESSES.find((item) => item.id === raw.id) ??
    PRESET_BUSINESSES.find((item) => item.trade === raw.trade) ??
    fallback;

  const name = clip(raw.name, 60) || preset.name;
  const owner = clip(raw.owner, 40) || preset.owner;
  const hoursLabel = clip(raw.hoursLabel, 80) || preset.hoursLabel;
  const autoText = clip(raw.autoText, 280) || preset.autoText;
  const services = Array.isArray(raw.services)
    ? raw.services
        .map((item) => clip(item, 40))
        .filter(Boolean)
        .slice(0, 8)
    : preset.services;

  return {
    ...cloneBusiness(preset),
    name,
    owner,
    hoursLabel,
    autoText,
    services: services.length > 0 ? services : preset.services,
  };
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}
