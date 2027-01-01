export const STREET_HINTS = [
  "Oak Street",
  "Pine Avenue",
  "Maple Drive",
  "Harbor Road",
  "Cedar Lane",
  "Main Street",
  "Lakeview Drive",
  "River Road",
] as const;

const STREET_FIXES: [RegExp, string][] = [
  [/\boak\s+stree?t?\b/gi, "Oak Street"],
  [/\bpine\s+ave(nue)?\b/gi, "Pine Avenue"],
  [/\bmaple\s+dr(ive)?\b/gi, "Maple Drive"],
  [/\bharbor\s+r(oa)?d\b/gi, "Harbor Road"],
  [/\bcedar\s+l(a)?n(e)?\b/gi, "Cedar Lane"],
];

export function normalizeStreetAddress(value: string): string {
  let next = value.replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of STREET_FIXES) {
    next = next.replace(pattern, replacement);
  }
  return next;
}

export function streetKeyterms(): string[] {
  return [...STREET_HINTS];
}
