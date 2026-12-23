import { expect, test } from "bun:test";
import { seedMatch, readMatch } from "../../lib/server/db/match";
import { acquireLease, commitDelivery, type Delivery } from "../../lib/server/db/delivery";
import { testDatabase } from "./database";

const db = testDatabase();

test("only the current owner may renew until expiry, and takeover advances the fence", async () => {
  await seedMatch(db, "lease");
  const lease = await acquireLease(db, "lease", "one");
  expect(lease).toMatchObject({ owner: "one", seq: 0 });
  expect(await acquireLease(db, "lease", "two")).toBeNull();
  const renewed = await acquireLease(db, "lease", "one");
  expect(renewed!.version).toBeGreaterThan(lease!.version);
  await db.match.update({ where: { id: "lease" }, data: { leaseUntil: new Date(0) } });
  const next = await acquireLease(db, "lease", "two");
  expect(next!.version).toBeGreaterThan(renewed!.version);
});

function wide(gameId: string): Delivery {
  return {
    ball: {
      innings: 1, over: 1, attempt: 1, striker: "Ari Shah", nonStriker: "Dev Rai",
      bowler: "Tej Nair", batRuns: 0, wicket: null,
      extras: { wides: 1, noBalls: 0, byes: 0, legByes: 0 },
      timestamp: "2026-01-02T03:04:05.000Z",
      score: { runs: 1, wickets: 0, legalBalls: 0, target: null },
    },
    state: { striker: 0, attempt: 1 },
    predictionTarget: { gameId, innings: 1, over: 2 },
  };
}

test("a committed wide locks its over, queues work and survives restart and reseeding", async () => {
  const matchId = "resume";
  await seedMatch(db, matchId);
  const lease = (await acquireLease(db, matchId, "sim"))!;
  const { gameId } = lease;
  const delivery = wide(gameId);
  const ball = await commitDelivery(db, lease, delivery);
  expect(ball).toEqual({ ...delivery.ball, type: "ball", matchId, gameId, seq: 1 });
  await db.$disconnect();
  await seedMatch(db, matchId);
  const { game, snapshot } = await readMatch(db, matchId);
  expect(game.state).toEqual({ striker: 0, attempt: 1 });
  expect(snapshot).toMatchObject({ seq: 1, score: delivery.ball.score, predictionTarget: delivery.predictionTarget });
  expect(await db.over.findMany({ where: { gameId }, orderBy: { over: "asc" } })).toMatchObject([
    { over: 1, state: "locked", runs: 1, attempts: 1 },
    { over: 2, state: "open", attempts: 0 },
  ]);
  const saved = await db.ball.findUniqueOrThrow({ where: { matchId_seq: { matchId, seq: 1 } } });
  expect(saved.timestamp.toISOString()).toBe(delivery.ball.timestamp);
  expect(await db.job.findFirst({ where: { kind: "commentary", sourceId: saved.id } })).toBeTruthy();
});

test("a stale lease and simultaneous duplicates cannot advance the cursor twice", async () => {
  const matchId = "race";
  await seedMatch(db, matchId);
  const old = (await acquireLease(db, matchId, "sim"))!;
  const lease = (await acquireLease(db, matchId, "sim"))!;
  const delivery = wide(lease.gameId);
  expect(await commitDelivery(db, old, delivery)).toBeNull();
  const results = await Promise.all([
    commitDelivery(db, lease, delivery),
    commitDelivery(db, lease, delivery),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(await db.ball.count({ where: { matchId } })).toBe(1);
  expect((await readMatch(db, matchId)).snapshot.seq).toBe(1);
});

test("a rejected over update rolls back the inserted ball and cursor together", async () => {
  const matchId = "rollback";
  await seedMatch(db, matchId);
  const lease = (await acquireLease(db, matchId, "sim"))!;
  const delivery = wide(lease.gameId);
  delivery.ball.attempt = 2;
  await expect(commitDelivery(db, lease, delivery)).rejects.toThrow("Unexpected over");
  expect(await db.ball.count({ where: { matchId } })).toBe(0);
  expect((await readMatch(db, matchId)).snapshot.seq).toBe(0);
});
