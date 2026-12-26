import type { PrismaClient } from "@prisma/client";
import type { LeaderboardResponse, LiveEvent } from "../contracts";
import { startSettlement } from "./settlement";

export function readLeaderboard(db: PrismaClient, matchId: string): Promise<LeaderboardResponse | null> {
  return db.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: matchId }, select: { currentGameId: true },
    });
    if (!match) return null;
    const gameId = match.currentGameId;
    const rows = await tx.standing.findMany({
      where: { gameId },
      orderBy: [{ points: "desc" }, { userId: "asc" }],
      select: { userId: true, points: true },
    });
    const users = await tx.user.findMany({
      where: { id: { in: rows.map((row) => row.userId) } },
      select: { id: true, name: true },
    });
    const names = new Map(users.map(({ id, name }) => [id, name]));
    let rank = 0;
    const standings = rows.map(({ userId, points }, index) => {
      if (points !== rows[index - 1]?.points) rank = index + 1;
      return { userId, name: names.get(userId) ?? "Former fan", points, rank };
    });
    return { gameId, standings };
  });
}

type LeaderboardEvent = Extract<LiveEvent, { type: "leaderboard" }>;

export function startRankedSettlement(db: PrismaClient, publish: (event: LeaderboardEvent) => void, hints?: EventTarget) {
  const publisher = leaderboardPublisher(db, publish);
  const stop = startSettlement(db, publisher.onSettled, hints);
  return async () => {
    await stop();
    await publisher.drain();
  };
}

export function leaderboardPublisher(db: PrismaClient, publish: (event: LeaderboardEvent) => void) {
  // Settlement runs independently. Serialize snapshots so a slow read cannot
  // overwrite a newer broadcast while the worker drains a backlog.
  let pending = Promise.resolve();
  return {
    onSettled(gameId: string) {
      pending = pending.then(async () => {
        const { matchId } = await db.game.findUniqueOrThrow({
          where: { id: gameId }, select: { matchId: true },
        });
        const board = await readLeaderboard(db, matchId);
        if (board?.gameId === gameId) publish({ type: "leaderboard", matchId, ...board });
      }).catch(() => console.error("Leaderboard update unavailable"));
      return pending;
    },
    drain: () => pending,
  };
}
