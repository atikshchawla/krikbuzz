import { askMatch, type Generate } from "./ask";
import { requireUser } from "./auth";
import { getDb } from "./db/client";
import { readMatchFeed } from "./db/match-feed";

export async function handleAsk(request: Request, matchId: string, generate: Generate) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;

  const headers = { "Cache-Control": "no-store" };
  const body = await request.json().catch(() => null);
  if (typeof body?.question !== "string" || !body.question.trim() || body.question.length > 280) {
    return Response.json({ error: "Enter a question of up to 280 characters." }, { status: 400, headers });
  }
  try {
    const db = getDb();
    const match = await db.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) return Response.json({ error: "Match not found" }, { status: 404, headers });

    // Finish the bounded replay before inference. Never hold a transaction open for AI.
    const feed = await readMatchFeed(db, matchId);
    return Response.json(await askMatch(feed, body.question.trim(), generate), { headers });
  } catch {
    return Response.json({ error: "Match data unavailable" }, { status: 503, headers });
  }
}
