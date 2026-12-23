import type { BallsResponse } from "@/lib/contracts";
import { getDb } from "@/lib/server/db/client";
import { readBalls } from "@/lib/server/db/match";

export async function GET(request: Request, context: RouteContext<"/api/matches/[id]/balls">) {
  const headers = { "Cache-Control": "no-store" };
  const values = new URL(request.url).searchParams.getAll("since");
  const cursor = values[0] ?? "0";
  const since = Number(cursor);
  if (values.length > 1 || !/^\d+$/.test(cursor) || !Number.isSafeInteger(since)) {
    return Response.json({ error: "Invalid since" }, { status: 400, headers });
  }
  const { id } = await context.params;
  try {
    const db = getDb();
    const match = await db.match.findUnique({ where: { id }, select: { seq: true } });
    if (!match) return Response.json({ error: "Match not found" }, { status: 404, headers });
    const balls = await readBalls(db, id, since, match.seq);
    return Response.json({ balls } satisfies BallsResponse, { headers });
  } catch {
    return Response.json({ error: "History unavailable" }, { status: 503, headers });
  }
}
