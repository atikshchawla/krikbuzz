import { createHmac, timingSafeEqual } from "node:crypto";
import { askMatch, type FollowStat, type Generate } from "./ask";
import { requireUser } from "./auth";
import { getDb } from "./db/client";
import { readJson } from "./read-json";
import { readMatchFeed } from "./db/match-feed";

export async function handleAsk(request: Request, matchId: string, generate: Generate) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;

  const headers = new Headers({ "Cache-Control": "no-store" });
  const input = await readJson(request);
  if (input instanceof Response) return input;
  const body = input.value;
  if (!body || typeof body !== "object" || !("question" in body) ||
      typeof body.question !== "string" || !body.question.trim() || body.question.length > 280) {
    return Response.json({ error: "Enter a question of up to 280 characters." }, { status: 400, headers });
  }
  try {
    const db = getDb();
    const match = await db.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) return Response.json({ error: "Match not found" }, { status: 404, headers });

    // Finish the bounded replay before inference. Never hold a transaction open for AI.
    const feed = await readMatchFeed(db, matchId);
    // Authenticate just the previous intent. No transcript or score travels between turns.
    const credential = request.headers.get("authorization") ?? request.headers.get("cookie");
    const sign = (intent: string) => createHmac("sha256", process.env.SESSION_SECRET!)
      .update(JSON.stringify(["ask-v1", user.id, credential, matchId, feed.gameId, intent]))
      .digest("base64url");
    const token = request.headers.get("X-Ask-Context") ?? "";
    const parts = /^(([a-zA-Z]{1,20})\.([012]))\.([\w-]{43})$/.exec(token);
    // Only the grounded answer path below can issue a signed FollowStat.
    const previous = parts && timingSafeEqual(Buffer.from(parts[4]), Buffer.from(sign(parts[1])))
      ? parts[2] as FollowStat : undefined;
    const result = await askMatch(feed, body.question.trim(), generate, {
      previous,
      remember(stat, innings) {
        const intent = stat + "." + (innings ?? 0);
        headers.set("X-Ask-Context", intent + "." + sign(intent));
      },
    });
    return Response.json(result, { headers });
  } catch {
    return Response.json({ error: "Match data unavailable" }, { status: 503, headers });
  }
}
