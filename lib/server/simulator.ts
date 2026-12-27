import type { PrismaClient } from "@prisma/client";
import type { BallEvent, PredictionTarget } from "../contracts";
import { opening, reduceBall, type Outcome, type Position } from "../t20";
import { acquireLease, commitDelivery } from "./db/delivery";
import { nextTeams, seedMatch } from "./db/match";

function sample(): Outcome {
  const roll = Math.random();
  if (roll < 0.035) return { wides: 1 };
  if (roll < 0.05) return { noBalls: 1, batRuns: Math.random() < 0.5 ? 1 : 0 };
  if (roll < 0.06) return { byes: 1 };
  if (roll < 0.07) return { legByes: 1 };
  if (roll < 0.12) return { dismissal: roll < 0.10 ? "caught" : "bowled" };
  if (roll < 0.40) return {};
  if (roll < 0.72) return { batRuns: 1 };
  if (roll < 0.82) return { batRuns: 2 };
  return { batRuns: roll < 0.94 ? 4 : 6 };
}

export async function deliver(
  db: PrismaClient, matchId: string, owner: string, outcome = sample(), hints?: EventTarget,
) {
  const lease = await acquireLease(db, matchId, owner);
  if (!lease) return null;
  const { snapshot, game } = lease;

  // The public snapshot holds the last score. Private state starts the next innings.
  const before = snapshot.seq === 0 || game.endedAt ? opening : game.state as Position;
  const { ball, end, next } = reduceBall(game.endedAt ? nextTeams(game) : game, before, outcome);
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
  const event = await commitDelivery(db, lease, {
    ball: { ...ball, timestamp: new Date().toISOString() },
    state: next, predictionTarget, end,
    previousGame: game.endedAt ? game : undefined,
  });
  if (event && end) {
    hints?.dispatchEvent(new Event("settlement"));
    if (end !== "over") hints?.dispatchEvent(new Event("summary"));
  }
  return event;
}

export async function startSimulator({
  db, matchId = "demo", owner = crypto.randomUUID(), onBall, hints,
}: {
  db: PrismaClient;
  matchId?: string;
  owner?: string;
  hints?: EventTarget;
  onBall?: (ball: BallEvent) => void;
}) {
  await seedMatch(db, matchId);
  let pending: Promise<void> | undefined;
  // Skip overlapping ticks. Never replay wall-clock time after a pause.
  const timer = setInterval(() => {
    if (pending) return;
    pending = deliver(db, matchId, owner, undefined, hints)
      .then((ball) => { if (ball) onBall?.(ball); })
      .catch(() => console.error("Simulator tick failed"))
      .finally(() => { pending = undefined; });
  }, 2500);

  return async () => {
    clearInterval(timer);
    await pending;
    await db.match.updateMany({
      where: { id: matchId, leaseOwner: owner },
      data: { leaseOwner: null, leaseUntil: new Date(0) },
    });
  };
}
