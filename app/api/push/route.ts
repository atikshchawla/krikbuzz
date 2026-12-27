import { readJson } from "@/lib/server/read-json";
import { connection } from "next/server";
import { checkCredentialsRequest } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/client";
import { parseSubscription, vapidDetails } from "@/lib/server/push";

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  await connection();
  return reply({ publicKey: vapidDetails()?.publicKey ?? null });
}

async function handle(request: Request) {
  if (!request.headers.get("origin")) return reply({}, 403);
  const error = checkCredentialsRequest(request);
  if (error) return error;
  const body = await readJson(request, 4096);
  if (body instanceof Response) return body;
  const subscription = parseSubscription(body.value);
  if (!subscription) return reply({}, 400);
  const where = { ...subscription, matchId: "demo" };
  try {
    const subscriptions = getDb().pushSubscription;
    if (request.method === "DELETE") {
      await subscriptions.deleteMany({ where });
      return reply({ enabled: false });
    }
    if (request.method === "POST") {
      const found = await subscriptions.findFirst({ where: { ...where, wickets: true, subscribedAt: { not: null } }, select: { id: true } });
      return reply({ enabled: Boolean(found) });
    }
    if (!vapidDetails()) return reply({}, 503);
    // Require matching key material even for an existing endpoint.
    await subscriptions.upsert({
      where, create: { ...where, subscribedAt: new Date() }, update: { wickets: true, subscribedAt: new Date() },
    });
    return reply({ enabled: true });
  } catch {
    return reply({}, 503);
  }
}

export { handle as PUT, handle as DELETE, handle as POST };
