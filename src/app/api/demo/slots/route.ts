import { sanitizeBusiness } from "@/lib/businesses";
import { sampleOccupiedStarts } from "@/lib/calendar";
import { generateSlots } from "@/lib/slots";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const business = sanitizeBusiness(raw.business);
  const timeZone = typeof raw.timeZone === "string" ? raw.timeZone : "America/New_York";
  const slots = generateSlots(business, timeZone, new Date(), 80, sampleOccupiedStarts(business, timeZone));
  return Response.json({ slots }, { headers: { "cache-control": "no-store" } });
}
