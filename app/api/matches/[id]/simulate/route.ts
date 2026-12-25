import { after } from "next/server";
import { notifyWicket } from "@/lib/server/wicket-delivery";
import { requireAdmin } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/client";
import { deliver } from "@/lib/server/simulator";

// The gateway and its Next child share a lease identity for this boot only.
// Standalone Next processes use their own identity and cannot bypass a live lease.
const owner = process.env.KRIKBUZZ_SIMULATOR_OWNER ?? crypto.randomUUID();

export async function POST(request: Request, context: RouteContext<"/api/matches/[id]/simulate">) {
  const user = await requireAdmin(request);
  if (user instanceof Response) return user;

  const { id } = await context.params;
  const headers = { "Cache-Control": "no-store" };
  try {
    const db = getDb();
    const ball = await deliver(db, id, owner);
    if (ball) {
      if (ball.wicket) after(() => notifyWicket(db, ball));
      return Response.json(ball, { headers });
    }
    const match = await db.match.findUnique({ where: { id }, select: { id: true } });
    if (!match) return Response.json({ error: "Match not found" }, { status: 404, headers });
    return Response.json({ error: "Simulator busy" }, { status: 409, headers });
  } catch {
    return Response.json({ error: "Simulation unavailable" }, { status: 503, headers });
  }
}
