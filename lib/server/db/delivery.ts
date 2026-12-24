import { Prisma, type PrismaClient } from "@prisma/client";
import { ObjectId } from "bson";
import type { BallEvent, PredictionTarget } from "@/lib/contracts";

export async function writeTransaction<T>(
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
  return writeTransaction(db, async (tx) => {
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

// Prisma's model updates can read IDs before updating and fetch rows again
// afterwards. Use the matched count from MongoDB in the same transaction.
async function update(
  tx: Prisma.TransactionClient,
  collection: "Match" | "Over" | "Game",
  updates: MongoUpdate[],
) {
  const reply = await tx.$runCommandRaw({ update: collection, updates, ordered: true });
  // MongoDB can acknowledge the command while rejecting an individual write.
  if (reply.ok !== 1 || reply.writeErrors || reply.writeConcernError || typeof reply.n !== "number") {
    throw new Error("Failed delivery update on " + collection);
  }
  return reply.n;
}

type MongoUpdate = {
  q: Prisma.InputJsonObject;
  u: Prisma.InputJsonObject;
  multi?: boolean;
  upsert?: boolean;
};

async function saveGame(tx: Prisma.TransactionClient, lease: Lease, delivery: Delivery) {
  const { ball, state, predictionTarget, end } = delivery;
  const snapshot = { innings: ball.innings, score: ball.score, state, predictionTarget };
  const fields = typeof end === "object"
    ? { ...snapshot, result: end.result, endedAt: { $date: ball.timestamp } }
    : snapshot;
  const updated = await update(tx, "Game", [{
    q: { _id: lease.gameId, matchId: lease.matchId, endedAt: null },
    u: { $set: fields },
  }]);
  if (updated) return lease.gameId;

  // Only rollover needs the old teams and advertised ID. Keep the final
  // snapshot untouched and switch the match cursor with the new opening ball.
  const last = await tx.game.findUniqueOrThrow({
    where: { id: lease.gameId, matchId: lease.matchId },
  });
  if (!last.endedAt || !last.predictionTarget) throw new Error("Missing next game");
  const { gameId } = last.predictionTarget;
  await tx.game.createMany({
    data: [{
      id: gameId, matchId: lease.matchId, home: last.home, away: last.away, ...snapshot,
      ...(typeof end === "object" && { result: end.result, endedAt: new Date(ball.timestamp) }),
    }],
  });
  await update(tx, "Match", [{ q: { _id: lease.matchId }, u: { $set: { currentGameId: gameId } } }]);
  return gameId;
}

export function commitDelivery(db: PrismaClient, lease: Lease, delivery: Delivery) {
  return writeTransaction(db, async (tx): Promise<BallEvent | null> => {
    const { owner, version, matchId, seq } = lease;
    const claimed = await update(tx, "Match", [{
      q: {
        _id: matchId, currentGameId: lease.gameId, seq, version,
        leaseOwner: owner, leaseUntil: { $gt: { $date: new Date().toISOString() } },
      },
      u: { $inc: { seq: 1 } },
    }]);
    if (!claimed) return null;

    const gameId = await saveGame(tx, lease, delivery);
    const { ball, predictionTarget, end } = delivery;
    const event = { ...ball, matchId, gameId, seq: seq + 1 };
    // Supplying the ObjectId lets both jobs reference the ball without a readback.
    const sourceId = new ObjectId().toHexString();
    await tx.ball.createMany({
      data: [{ id: sourceId, ...event, timestamp: new Date(ball.timestamp) }],
    });
    const { innings, over, attempt, batRuns, extras } = ball;
    const runs = batRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes;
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
    const overs: MongoUpdate[] = [{
      q: {
        gameId, innings, over, attempts: attempt - 1,
        state: attempt === 1 ? "open" : "locked",
      },
      u: { $set: { state: end ? "complete" : "locked", attempts: attempt }, $inc: { runs } },
    }];
    if (nextOver) {
      overs.push({
        q: nextOver,
        u: { $setOnInsert: { state: "open", attempts: 0, runs: 0 } },
        upsert: true,
      });
    }
    // Each single-document update must match or upsert exactly one row.
    if (await update(tx, "Over", overs) !== overs.length) {
      throw new Error("Unexpected over or attempt");
    }
    const endsInnings = end === "innings" || finished;
    if (endsInnings) {
      await update(tx, "Over", [{
        q: { gameId, innings, state: "open" }, u: { $set: { state: "void" } }, multi: true,
      }]);
    }

    const kinds = endsInnings ? ["commentary", "summary"] : ["commentary"];
    await tx.job.createMany({ data: kinds.map((kind) => ({ kind, sourceId })) });
    return { type: "ball", ...event };
  });
}
