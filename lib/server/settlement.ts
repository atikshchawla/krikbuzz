import type { PrismaClient } from "@prisma/client";
import { buckets, predictionPoints } from "../predictions";
import { update, writeTransaction } from "./db/transaction";

export function settleOver(db: PrismaClient, sourceId: string) {
  return writeTransaction(db, async (tx) => {
    const now = new Date();
    const job = await tx.job.updateMany({
      where: { kind: "settlement", sourceId, completedAt: null },
      data: { completedAt: now },
    });
    if (!job.count) return null;

    const target = await tx.ball.findUniqueOrThrow({
      where: { id: sourceId }, select: { gameId: true, innings: true, over: true },
    });
    const over = await tx.over.findUniqueOrThrow({
      where: { gameId_innings_over: target, state: "complete", attempts: { gt: 0 } },
    });
    if (over.settledAt) return null;
    await tx.over.update({ where: { id: over.id }, data: { settledAt: now } });

    const picks = await tx.prediction.findMany({
      where: target, select: { id: true, userId: true, bucket: true },
    });
    const awards = picks.map(({ id, userId, bucket }) => {
      const valid = buckets.find((value) => value === bucket);
      if (!valid) throw new Error("Invalid stored prediction");
      return { id, userId, points: predictionPoints(valid, over.runs) };
    });

    // Batch both writes so the number of round trips is independent of fan count.
    if (awards.length) {
      const saved = await update(tx, "Prediction", awards.map(({ id, points }) => ({
        q: { _id: { $oid: id }, points: null }, u: { $set: { points } },
      })));
      const credited = await update(tx, "Standing", awards.map(({ userId, points }) => ({
        q: { gameId: target.gameId, userId: { $oid: userId } },
        u: { $inc: { points } }, upsert: true,
      })));
      if (saved !== awards.length || credited !== saved) throw new Error("Incomplete settlement");
    }
    return target.gameId;
  });
}

export function startSettlement(db: PrismaClient, onSettled?: (gameId: string) => void) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  async function processNext() {
    const job = await db.job.findFirst({
      where: { kind: "settlement", completedAt: null, retryAt: { lte: new Date() } },
      orderBy: { retryAt: "asc" },
      select: { id: true, sourceId: true },
    });
    if (!job) return false;

    const gameId = await settleOver(db, job.sourceId).catch(async (error) => {
      // A bad job must not block newer overs. Keep it durable for retry.
      await db.job.updateMany({
        where: { id: job.id, completedAt: null },
        data: { attempts: { increment: 1 }, retryAt: new Date(Date.now() + 10_000) },
      });
      throw error;
    });
    if (gameId) onSettled?.(gameId);
    return true;
  }

  async function run() {
    try {
      while (!stopped && await processNext()) {
        // Drain the backlog serially, checking for shutdown between transactions.
      }
    } catch {
      console.error("Prediction settlement failed");
    }
    if (!stopped) {
      timer = setTimeout(() => { pending = run(); }, 1000);
      timer.unref();
    }
  }
  let pending = run();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await pending;
  };
}
