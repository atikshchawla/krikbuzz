import type { PrismaClient } from "@prisma/client";
import type { PredictionTarget } from "../contracts";
import { opening, reduceBall, type Outcome, type Position } from "../t20";
import { acquireLease, commitDelivery } from "./db/delivery";
import { readMatch } from "./db/match";

export async function deliver(
  db: PrismaClient, matchId: string, owner: string, outcome: Outcome,
) {
  const lease = await acquireLease(db, matchId, owner);
  if (!lease) return null;
  const { snapshot, game, version } = await readMatch(db, matchId);
  if (version !== lease.version || snapshot.seq !== lease.seq || game.id !== lease.gameId) {
    return null;
  }

  // The public snapshot holds the last score. Private state starts the next innings.
  const before = snapshot.seq === 0 || game.endedAt ? opening : game.state as Position;
  const { ball, end, next } = reduceBall(game, before, outcome);
  const gameId = game.endedAt ? snapshot.predictionTarget!.gameId : game.id;
  let predictionTarget: PredictionTarget;
  if (end === "innings" || (ball.over === 20 && ball.innings === 1)) {
    predictionTarget = { gameId, innings: 2, over: 1 };
  } else if (typeof end === "object" || ball.over === 20) {
    const advertised = snapshot.predictionTarget;
    predictionTarget = advertised && advertised.gameId !== gameId
      ? advertised : { gameId: crypto.randomUUID(), innings: 1, over: 1 };
  } else {
    predictionTarget = { gameId, innings: ball.innings, over: ball.over + 1 };
  }
  return commitDelivery(db, lease, {
    ball: { ...ball, timestamp: new Date().toISOString() },
    state: next, predictionTarget, end,
  });
}
