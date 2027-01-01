export const dynamic = "force-dynamic";

export async function POST() {
  return new Response("Live voice is off in this portfolio demo.", { status: 503 });
}
