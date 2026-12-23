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
};

export function commitDelivery(db: PrismaClient, lease: Lease, delivery: Delivery) {
  return write(db, async (tx): Promise<BallEvent | null> => {
    const { owner, version, matchId, gameId, seq } = lease;
    const claimed = await tx.match.updateMany({
      where: {
        id: matchId, currentGameId: gameId, seq, version,
        leaseOwner: owner, leaseUntil: { gt: new Date() },
      },
      data: { seq: { increment: 1 } },
    });
    if (!claimed.count) return null;

    const { ball, state, predictionTarget } = delivery;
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
      data: { state: "locked", runs: { increment: runs }, attempts: attempt },
    });
    if (!updated.count) throw new Error("Unexpected over or attempt");
    if (predictionTarget) {
      await tx.over.upsert({
        where: { gameId_innings_over: predictionTarget },
        create: predictionTarget,
        update: {},
      });
    }
    await tx.game.update({
      where: { id: gameId },
      data: { innings, score, state, predictionTarget: { set: predictionTarget } },
    });
    await tx.job.create({ data: { kind: "commentary", sourceId: saved.id } });
    return { type: "ball", ...event };
  });
}
