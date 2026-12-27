import type { Game, Prisma, PrismaClient } from "@prisma/client";
import type { BallEvent, Innings, MatchSnapshot } from "@/lib/contracts";

const home = {
  name: "Mumbai",
  players: [
    "Ari Shah", "Dev Rai", "Neil Sen", "Adi Kale", "Sam Bose", "Jay Roy",
    "Kiran Das", "Ira Dhar", "Hari Pal", "Nikhil Nath", "Vik Seth",
  ],
};
const away = {
  name: "Chennai",
  players: [
    "Tej Nair", "Aman Gill", "Ash Singh", "Naveen Rao", "Sahil Dev", "Ram Ali",
    "Akash Lal", "Yash Sah", "Parth Dey", "Sid Bedi", "Dhruv Jain",
  ],
};

export function nextTeams(game: Pick<Game, "matchId" | "home" | "away">) {
  const samePlayers = (players: string[], original: string[]) =>
    players.length === original.length && players.every((name, i) => name === original[i]);
  if (game.matchId === "demo" && game.home.name === "Harbour Hawks" && game.away.name === "Summit Foxes" &&
      samePlayers(game.home.players, home.players) && samePlayers(game.away.players, away.players)) {
    return { home, away };
  }
  return { home: game.home, away: game.away };
}

export async function seedMatch(db: PrismaClient, matchId = "demo") {
  await db.$transaction(async (tx) => {
    if (await tx.match.findUnique({ where: { id: matchId } })) return;
    const gameId = crypto.randomUUID();
    const predictionTarget = { gameId, innings: 1, over: 1 };
    await tx.match.create({ data: { id: matchId, currentGameId: gameId } });
    await tx.game.create({
      data: {
        id: gameId, matchId, home, away, innings: 1, predictionTarget,
        score: { runs: 0, wickets: 0, legalBalls: 0, target: null },
        state: {},
      },
    });
    await tx.over.create({ data: predictionTarget });
  });
}

function inning(value: number): Innings {
  if (value !== 1 && value !== 2) throw new Error("Invalid stored innings");
  return value;
}

export function readMatch(db: PrismaClient, matchId: string) {
  return db.$transaction((tx) => readMatchInTransaction(tx, matchId));
}

export async function readMatchInTransaction(tx: Prisma.TransactionClient, matchId: string) {
  const match = await tx.match.findUniqueOrThrow({ where: { id: matchId } });
  const game = await tx.game.findUniqueOrThrow({ where: { id: match.currentGameId } });
  const { home, away, predictionTarget, score } = game;
  const innings = inning(game.innings);
  const snapshot: MatchSnapshot = {
    matchId, gameId: game.id, seq: match.seq, innings, score,
    battingTeam: innings === 1 ? home.name : away.name,
    bowlingTeam: innings === 1 ? away.name : home.name,
    predictionTarget: predictionTarget && {
      ...predictionTarget, innings: inning(predictionTarget.innings),
    },
  };
  return { snapshot, game, version: match.version };
}

// The caller captures through from a committed snapshot before starting replay.
export async function readBalls(
  db: PrismaClient, matchId: string, since: number, through: number,
): Promise<BallEvent[]> {
  const events: BallEvent[] = [];
  let cursor = since;
  while (cursor < through) {
    const page = await db.ball.findMany({
      where: { matchId, seq: { gt: cursor, lte: through } },
      orderBy: { seq: "asc" },
      take: 256,
      omit: { id: true },
    });
    if (!page.length) throw new Error("Missing delivery in replay");
    for (const { teamChange, ...ball } of page) {
      if (ball.seq !== cursor + 1) throw new Error("Missing delivery in replay");
      events.push({
        ...ball,
        ...(teamChange && { teamChange }),
        type: "ball",
        innings: inning(ball.innings),
        timestamp: ball.timestamp.toISOString(),
      });
      cursor = ball.seq;
    }
  }
  return events;
}
