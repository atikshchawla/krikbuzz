import { nextTeams, readMatchInTransaction } from "./match";
import type { Game, Prisma, PrismaClient } from "@prisma/client";
import { update, writeTransaction, type MongoUpdate } from "./transaction";
import { ObjectId } from "bson";
import type { BallEvent, PredictionTarget } from "@/lib/contracts";

export function acquireLease(db: PrismaClient, matchId: string, owner: string) {
  return writeTransaction(db, async (tx) => {
    const now = new Date();
    const acquired = await update(tx, "Match", [{
      q: { _id: matchId, $or: [{ leaseOwner: owner }, { leaseUntil: { $lte: { $date: now.toISOString() } } }] },
      u: {
        $set: { leaseOwner: owner, leaseUntil: { $date: new Date(now.getTime() + 10_000).toISOString() } },
        $inc: { version: 1 },
      },
    }]);
    if (!acquired) return null;
    // Capture reducer inputs under the same fence, before releasing the Match write.
    const { snapshot, game, version } = await readMatchInTransaction(tx, matchId);
    // Only the fenced writer opens or closes overs. Picks can change the
    // submission count, so still guard each void in the delivery transaction.
    const openOvers = await tx.over.findMany({
      where: { gameId: game.id, state: "open" },
      select: { innings: true, over: true },
    });
    return { matchId, owner, version, seq: snapshot.seq, gameId: game.id, snapshot, game, openOvers };
  });
}

export type Lease = NonNullable<Awaited<ReturnType<typeof acquireLease>>>;

export type Delivery = {
  previousGame?: Game;
  ball: Omit<BallEvent, "type" | "matchId" | "gameId" | "seq" | "teamChange">;
  state: Prisma.InputJsonObject;
  predictionTarget: PredictionTarget | null;
  end?: "over" | "innings" | { result: string };
};

export function commitDelivery(db: PrismaClient, lease: Lease, delivery: Delivery) {
  return writeTransaction(db, async (tx): Promise<BallEvent | null> => {
    const { owner, version, matchId, seq } = lease;
    // The same fence protects the snapshot used by the reducer and the rollover.
    const { previousGame, ball, predictionTarget, end, state } = delivery;
    const nextId = previousGame?.predictionTarget?.gameId;
    if (previousGame && (!previousGame.endedAt || previousGame.id !== lease.gameId ||
        previousGame.matchId !== matchId || !nextId || nextId === lease.gameId)) {
      throw new Error("Invalid previous game");
    }
    const gameId = nextId ?? lease.gameId;
    const claimed = await update(tx, "Match", [{
      q: {
        _id: matchId, currentGameId: lease.gameId, seq, version,
        leaseOwner: owner, leaseUntil: { $gt: { $date: new Date().toISOString() } },
      },
      u: { $inc: { seq: 1 }, ...(previousGame && { $set: { currentGameId: gameId } }) },
    }]);
    if (!claimed) return null;

    const snapshot = { innings: ball.innings, score: ball.score, state, predictionTarget };
    let teamChange: BallEvent["teamChange"];
    if (previousGame) {
      const { home, away } = nextTeams(previousGame);
      if (home.name !== previousGame.home.name || away.name !== previousGame.away.name) {
        teamChange = { battingTeam: home.name, bowlingTeam: away.name };
      }
      await tx.game.createMany({
        data: [{
          id: gameId, matchId, home, away, ...snapshot,
          ...(typeof end === "object" && { result: end.result, endedAt: new Date(ball.timestamp) }),
        }],
      });
    } else {
      const fields = typeof end === "object"
        ? { ...snapshot, result: end.result, endedAt: { $date: ball.timestamp } }
        : snapshot;
      const updated = await update(tx, "Game", [{
        q: { _id: gameId, matchId, endedAt: null },
        u: { $set: fields },
      }]);
      if (!updated) throw new Error("Expected active game");
    }
    const event = { ...ball, matchId, gameId, seq: seq + 1, ...(teamChange && { teamChange }) };
    // Supplying the ObjectId lets jobs reference the ball without a readback.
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
    const endsInnings = end === "innings" || finished;
    if (endsInnings) {
      for (const pending of lease.openOvers) {
        if (pending.innings !== innings || pending.over === over) continue;
        overs.push({
          q: { gameId, innings, over: pending.over, state: "open" },
          u: { $set: { state: "void" } },
        });
      }
    }
    // A multi-update could mask a missed attempt in the aggregate count.
    // Each single-document update must match or upsert exactly one row.
    if (await update(tx, "Over", overs) !== overs.length) {
      throw new Error("Unexpected over or attempt");
    }

    const kinds = endsInnings ? ["commentary", "summary"] : ["commentary"];
    if (end) kinds.push("settlement");
    await tx.job.createMany({
      data: kinds.map((kind) => ({ kind, sourceId, ...(kind === "settlement" && { completedAt: null }) })),
    });
    return { type: "ball", ...event };
  });
}
