import { getDb } from "@/lib/server/db/client";
import { readLeaderboard } from "@/lib/server/leaderboard";

export async function GET(_request: Request, context: RouteContext<"/api/matches/[id]/leaderboard">) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  try {
    const board = await readLeaderboard(getDb(), id);
    if (!board) return Response.json({ error: "Match not found" }, { status: 404, headers });
    return Response.json(board, { headers });
  } catch {
    return Response.json({ error: "Standings unavailable" }, { status: 503, headers });
  }
}
