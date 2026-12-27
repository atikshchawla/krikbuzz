import type { Feed } from "@/lib/live-feed";
import { recordBall } from "@/lib/scorecard";
import type { PrismaClient } from "@prisma/client";
import { archivedBalls } from "./archive";

const pageSize = 10;

async function completedGames(db: PrismaClient, matchId: string) {
  const match = await db.match.findUnique({
    where: { id: matchId }, select: { currentGameId: true },
  });
  if (!match) return null;
  return {
    matchId, id: { not: match.currentGameId },
    endedAt: { not: null }, result: { not: null }, innings: 2,
  };
}

export async function readHistory(db: PrismaClient, matchId: string, before?: string) {
  const completed = await completedGames(db, matchId);
  if (!completed) return { games: [] };
  const cursor = before && await db.game.findFirst({
    where: { ...completed, AND: { id: before } },
    select: { startedAt: true },
  });
  if (before && !cursor) return { games: [] };
  const rows = await db.game.findMany({
    where: {
      ...completed,
      ...(cursor && { OR: [
        { startedAt: { lt: cursor.startedAt } },
        { startedAt: cursor.startedAt, id: { lt: before } },
      ] }),
    },
    select: {
      id: true, startedAt: true, result: true, score: true,
      home: { select: { name: true } }, away: { select: { name: true } },
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: pageSize + 1,
  });
  return {
    games: rows.slice(0, pageSize),
    next: rows.length > pageSize ? rows[pageSize - 1].id : undefined,
  };
}

export async function readArchivedGame(db: PrismaClient, matchId: string, gameId: string) {
  const completed = await completedGames(db, matchId);
  if (!completed) return null;
  const game = await db.game.findFirst({
    where: { ...completed, AND: { id: gameId } },
    select: { startedAt: true, result: true, home: true, away: true, score: true },
  });
  if (!game) return null;

  // A single snapshot prevents a mid-page archive or restore from splitting the scorecard.
  const scorecard: Feed["scorecard"] = {};
  const seq = await db.$transaction(async tx => {
    const archive = await tx.gameArchive.findUnique({ where: { gameId, matchId } });
    if (archive) {
      for (const ball of await archivedBalls(archive)) recordBall(scorecard, ball);
      return archive.lastSeq;
    }
    return foldRaw(tx, matchId, gameId, scorecard);
  });
  if (!seq) return null;
  const feed: Feed = {
    matchId, gameId, seq, innings: 2, scorecard, balls: [], score: game.score,
    battingTeam: game.away.name, bowlingTeam: game.home.name,
    lineups: { 1: game.home.players, 2: game.away.players },
  };
  return { startedAt: game.startedAt, result: game.result, feed };
}

async function foldRaw(db: Pick<PrismaClient, "ball">, matchId: string, gameId: string, scorecard: Feed["scorecard"]) {
  // Seek within each innings using the game/innings/sequence index. Extras can
  // extend an innings beyond 120 attempts, so fold pages until exhausted.
  let seq = 0;
  for (const innings of [1, 2] as const) {
    while (true) {
      const page = await db.ball.findMany({
        where: { matchId, gameId, innings, seq: { gt: seq } },
        orderBy: { seq: "asc" }, take: 128, omit: { id: true, teamChange: true },
      });
      for (const ball of page) {
        if (seq && ball.seq !== seq + 1) return null;
        recordBall(scorecard, {
          ...ball, type: "ball", innings, timestamp: ball.timestamp.toISOString(),
        });
        seq = ball.seq;
      }
      if (page.length < 128) break;
    }
    if (!scorecard[innings]) return null;
  }
  return seq;
}
