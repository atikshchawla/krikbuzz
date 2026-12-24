import type { PrismaClient } from "@prisma/client";
import { initialFeed } from "@/lib/live-feed";
import { readBalls, readMatch } from "./match";

export async function readMatchFeed(db: PrismaClient, matchId: string) {
  const { game, snapshot } = await readMatch(db, matchId);
  // Match sequences span games. Seek the indexed opening attempt rather
  // than estimating the game's length from the number of legal balls.
  const first = snapshot.seq && await db.ball.findFirstOrThrow({
    where: { gameId: game.id, innings: 1 },
    orderBy: { seq: "asc" },
    select: { seq: true },
  });
  const history = first ? await readBalls(db, matchId, first.seq - 1, snapshot.seq) : [];
  return initialFeed(snapshot, history, { 1: game.home.players, 2: game.away.players });
}
