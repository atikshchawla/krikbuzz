import type { Prisma, PrismaClient } from "@prisma/client";
import type { OverPredictionRequest } from "../contracts";
import { update, writeTransaction } from "./db/transaction";

async function matchTarget(tx: Prisma.TransactionClient, id: string) {
  const match = await tx.match.findUnique({ where: { id } });
  if (!match) return null;
  return tx.game.findUniqueOrThrow({
    where: { id: match.currentGameId, matchId: id },
    select: { id: true, predictionTarget: true },
  });
}

export function readPredictions(db: PrismaClient, id: string, userId?: string) {
  return db.$transaction(async (tx) => {
    const game = await matchTarget(tx, id);
    if (!game) return null;
    const advertised = game.predictionTarget;
    const open = advertised && await tx.over.findUnique({
      where: { gameId_innings_over: advertised, state: "open", attempts: 0 },
    });
    const target = open ? advertised : null;
    const saved = userId && target ? await tx.prediction.findUnique({
      where: { gameId_innings_over_userId: { ...target, userId } },
    }) : null;
    const previous = userId ? await tx.prediction.findMany({
      where: { userId, gameId: game.id, ...(saved && { NOT: { id: saved.id } }) },
      orderBy: [{ innings: "desc" }, { over: "desc" }],
      select: { gameId: true, innings: true, over: true, bucket: true, points: true },
      take: 3,
    }) : [];
    const overs = previous.length ? await tx.over.findMany({
      where: { OR: previous.map(({ gameId, innings, over }) => ({ gameId, innings, over })) },
    }) : [];
    const recent = previous.map((pick) => {
      const result = overs.find((row) => row.gameId === pick.gameId &&
        row.innings === pick.innings && row.over === pick.over);
      if (!result) throw new Error("Missing prediction over");
      return { ...pick, state: result.state, runs: result.runs };
    });
    const score = userId ? await tx.standing.findUnique({
      where: { gameId_userId: { gameId: game.id, userId } }, select: { points: true },
    }) : null;
    // Only strictly higher scores precede a shared rank.
    const standing = score && {
      points: score.points,
      rank: 1 + await tx.standing.count({
        where: { gameId: game.id, points: { gt: score.points } },
      }),
    };
    return { target, bucket: saved?.bucket ?? null, recent, standing };
  });
}

type Pick = OverPredictionRequest & { gameId?: string };
type Decision = "accepted" | "duplicate" | "locked" | "missing";
type Submission = {
  userId: string;
  pick: Pick;
  resolve: (result: Decision) => void;
  reject: (error: unknown) => void;
};

function saveBatch(db: PrismaClient, id: string, batch: Submission[]) {
  return writeTransaction(db, async (tx): Promise<Decision[]> => {
    const game = await matchTarget(tx, id);
    if (!game) return batch.map(() => "missing");
    const target = game.predictionTarget;
    if (!target) return batch.map(() => "locked");

    const existing = await tx.prediction.findMany({
      where: { ...target, userId: { in: batch.map(({ userId }) => userId) } },
      select: { userId: true },
    });
    const seen = new Set(existing.map(({ userId }) => userId));
    const data: Prisma.PredictionCreateManyInput[] = [];
    const decisions = batch.map(({ userId, pick }): Decision => {
      // Bind older clients without a game ID to the first read, even on retry.
      pick.gameId ??= target.gameId;
      if (pick.gameId !== target.gameId || pick.innings !== target.innings ||
          pick.over !== target.over) return "locked";
      if (seen.has(userId)) return "duplicate";
      seen.add(userId);
      data.push({ ...target, userId, bucket: pick.bucket });
      return "accepted";
    });
    if (!data.length) return decisions;

    // A real write conflicts with first-attempt locking, voiding and other writers.
    // The counter and unique picks roll back together on conflict.
    const matched = await update(tx, "Over", [{
      q: { ...target, state: "open", attempts: 0 },
      u: { $inc: { submissions: data.length } },
    }]);
    if (!matched) return batch.map(() => "locked");
    await tx.prediction.createMany({ data });
    return decisions;
  });
}

// Group arrivals during an in-flight transaction. Only MongoDB decides the lock
// and uniqueness across processes. No request is acknowledged before commit.
const queues = new WeakMap<PrismaClient, Map<string, Submission[]>>();

async function drain(db: PrismaClient, id: string, queue: Submission[]) {
  while (queue.length) {
    const batch = queue.splice(0, 100);
    try {
      const results = await saveBatch(db, id, batch);
      batch.forEach((item, index) => item.resolve(results[index]));
    } catch (error) {
      batch.forEach((item) => item.reject(error));
    }
  }
  queues.get(db)!.delete(id);
}

export function submitPrediction(db: PrismaClient, id: string, userId: string, pick: Pick) {
  let matches = queues.get(db);
  if (!matches) {
    matches = new Map();
    queues.set(db, matches);
  }
  return new Promise<Decision>((resolve, reject) => {
    const submission = { userId, pick: { ...pick }, resolve, reject };
    const pending = matches.get(id);
    if (pending) {
      pending.push(submission);
    } else {
      const queue = [submission];
      matches.set(id, queue);
      void drain(db, id, queue);
    }
  });
}
