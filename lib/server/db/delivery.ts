import { Prisma, type PrismaClient } from "@prisma/client";
import type { BallEvent, PredictionTarget } from "@/lib/contracts";

async function write<T>(
  db: PrismaClient,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(action);
    } catch (error) {
      if (
        attempt >= 3 ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034"
      ) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}

export function acquireLease(db: PrismaClient, matchId: string, owner: string) {
  return write(db, async (tx) => {
    const now = new Date();
    const acquired = await tx.match.updateMany({
      where: { id: matchId, OR: [{ leaseOwner: owner }, { leaseUntil: { lte: now } }] },
      data: {
        leaseOwner: owner,
        leaseUntil: new Date(now.getTime() + 10_000),
        version: { increment: 1 },
      },
    });
    if (!acquired.count) return null;
    const match = await tx.match.findUniqueOrThrow({ where: { id: matchId } });
    return { matchId, owner, version: match.version, seq: match.seq, gameId: match.currentGameId };
  });
}

export type Lease = NonNullable<Awaited<ReturnType<typeof acquireLease>>>;

export type Delivery = {
  ball: Omit<BallEvent, "type" | "matchId" | "gameId" | "seq">;
  state: Prisma.InputJsonObject;
  predictionTarget: PredictionTarget | null;
  end?: "over" | "innings" | { result: string };
};

// Leave the final score visible until the first delivery of the next game.
async function activeGame(tx: Prisma.TransactionClient, lease: Lease) {
  const current = await tx.game.findUniqueOrThrow({ where: { id: lease.gameId } });
  if (!current.endedAt) return current.id;
  const next = current.predictionTarget;
  if (!next) throw new Error("Missing next game");
  await tx.game.create({
    data: {
      id: next.gameId, matchId: lease.matchId, home: current.home, away: current.away,
      innings: 1, score: { runs: 0, wickets: 0, legalBalls: 0, target: null }, state: {},
    },
  });
  await tx.match.update({
    where: { id: lease.matchId }, data: { currentGameId: next.gameId },
  });
  return next.gameId;
}

export function commitDelivery(db: PrismaClient, lease: Lease, delivery: Delivery) {
  return write(db, async (tx): Promise<BallEvent | null> => {
    const { owner, version, matchId, seq } = lease;
    const claimed = await tx.match.updateMany({
      where: {
        id: matchId, currentGameId: lease.gameId, seq, version,
        leaseOwner: owner, leaseUntil: { gt: new Date() },
      },
      data: { seq: { increment: 1 } },
    });
    if (!claimed.count) return null;

    const gameId = await activeGame(tx, lease);
    const { ball, state, predictionTarget, end } = delivery;
    const event = { ...ball, matchId, gameId, seq: seq + 1 };
    const saved = await tx.ball.create({
      data: { ...event, timestamp: new Date(ball.timestamp) },
    });
    const { innings, over, attempt, batRuns, extras, score } = ball;
    const runs = batRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes;
    const updated = await tx.over.updateMany({
      where: {
        gameId, innings, over, attempts: attempt - 1,
        state: attempt === 1 ? "open" : "locked",
      },
      data: { state: end ? "complete" : "locked", runs: { increment: runs }, attempts: attempt },
    });
    if (!updated.count) throw new Error("Unexpected over or attempt");
    if (end === "innings" || typeof end === "object") {
      await tx.over.updateMany({
        where: { gameId, innings, state: "open" }, data: { state: "void" },
      });
      await tx.job.create({ data: { kind: "summary", sourceId: saved.id } });
    }
    const finished = typeof end === "object";
    if (finished && (!predictionTarget || predictionTarget.gameId === gameId ||
        predictionTarget.innings !== 1 || predictionTarget.over !== 1)) {
      throw new Error("Expected next game's opening over");
    }
    // Prediction availability must never gate the next delivery.
    const nextOver = predictionTarget ?? (
      end === "over" ? { gameId, innings, over: over + 1 } :
      end === "innings" ? { gameId, innings: 2, over: 1 } : null
    );
    if (nextOver) {
      await tx.over.upsert({
        where: { gameId_innings_over: nextOver },
        create: nextOver,
        update: {},
      });
    }
    await tx.game.update({
      where: { id: gameId },
      data: {
        innings, score, state, predictionTarget: { set: predictionTarget },
        ...(finished && { result: end.result, endedAt: saved.timestamp }),
      },
    });
    await tx.job.create({ data: { kind: "commentary", sourceId: saved.id } });
    return { type: "ball", ...event };
  });
}
