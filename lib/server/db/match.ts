import type { PrismaClient } from "@prisma/client";
import type { Innings, MatchSnapshot } from "@/lib/contracts";

const home = {
  name: "Harbour Hawks",
  players: [
    "Ari Shah", "Dev Rai", "Neil Sen", "Adi Kale", "Sam Bose", "Jay Roy",
    "Kiran Das", "Ira Dhar", "Hari Pal", "Nikhil Nath", "Vik Seth",
  ],
};
const away = {
  name: "Summit Foxes",
  players: [
    "Tej Nair", "Aman Gill", "Ash Singh", "Naveen Rao", "Sahil Dev", "Ram Ali",
    "Akash Lal", "Yash Sah", "Parth Dey", "Sid Bedi", "Dhruv Jain",
  ],
};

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

export function inning(value: number): Innings {
  if (value !== 1 && value !== 2) throw new Error("Invalid stored innings");
  return value;
}

export function readMatch(db: PrismaClient, matchId: string) {
  return db.$transaction(async (tx) => {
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
  });
}
