import type { BallsResponse } from "@/lib/contracts";
import { getDb } from "@/lib/server/db/client";

export async function GET(request: Request, context: RouteContext<"/api/matches/[id]/overs/[over]">) {
  const headers = { "Cache-Control": "no-store" };
  const { id, over } = await context.params;
  const query = new URL(request.url).searchParams;
  const gameId = query.get("gameId");
  const innings = query.get("innings");
  if (!gameId || (innings !== "1" && innings !== "2") || !/^([1-9]|1\d|20)$/.test(over)) {
    return Response.json({ error: "Invalid over selection" }, { status: 400, headers });
  }
  try {
    const rows = await getDb().ball.findMany({
      where: { matchId: id, gameId, innings: Number(innings), over: Number(over) },
      orderBy: { seq: "desc" }, omit: { id: true },
    });
    const balls: BallsResponse["balls"] = rows.map(({ teamChange, ...row }) => ({
      ...(teamChange && { teamChange }),
      ...row, type: "ball", innings: innings === "1" ? 1 : 2, timestamp: row.timestamp.toISOString(),
    }));
    return Response.json({ balls }, { headers });
  } catch {
    return Response.json({ error: "Over unavailable" }, { status: 503, headers });
  }
}
