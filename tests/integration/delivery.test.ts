import { expect, test } from "bun:test";
import { seedMatch, readMatch, readBalls } from "../../lib/server/db/match";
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
  expect(await commitDelivery(db, renewed!, wide(renewed!.gameId))).toBeNull();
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
  const before = await readMatch(db, matchId);
  await expect(commitDelivery(db, lease, delivery)).rejects.toThrow("Unexpected over");
  expect(await db.ball.count({ where: { matchId } })).toBe(0);
  expect(await readMatch(db, matchId)).toEqual(before);
  expect(await db.over.count({ where: { gameId: lease.gameId } })).toBe(1);
});

test("a chase closes the partial over and the next game continues the replay cursor", async () => {
  const matchId = "rollover";
  await seedMatch(db, matchId);
  const first = (await acquireLease(db, matchId, "sim"))!;
  const gameId = first.gameId;
  const opener = wide(gameId);
  await commitDelivery(db, first, opener);
  const last = wide(gameId);
  last.ball.attempt = 2;
  last.ball.wicket = { player: "Ari Shah", kind: "run out" };
  last.ball.extras.wides = 0;
  last.ball.score = { runs: 1, wickets: 10, legalBalls: 1, target: null };
  last.end = "innings";
  last.predictionTarget = { gameId, innings: 2, over: 1 };
  const tick = async (delivery: Delivery) =>
    commitDelivery(db, (await acquireLease(db, matchId, "sim"))!, delivery);
  // Voiding the advertised over must not hide a missed current-attempt guard.
  await expect(tick({ ...last, ball: { ...last.ball, attempt: 3 } }))
    .rejects.toThrow("Unexpected over");
  expect(await db.over.findFirst({ where: { gameId, innings: 1, over: 2 } }))
    .toMatchObject({ state: "open" });
  await tick(last);
  expect(await db.over.findFirst({ where: { gameId, innings: 1, over: 2 } }))
    .toMatchObject({ state: "void" });

  const nextId = crypto.randomUUID();
  const chase = wide(gameId);
  chase.ball.innings = 2;
  chase.ball.extras.wides = 2;
  chase.ball.score = { runs: 2, wickets: 0, legalBalls: 0, target: 2 };
  chase.end = { result: "Summit Foxes won" };
  chase.predictionTarget = { gameId: nextId, innings: 1, over: 1 };
  await tick(chase);
  expect((await readMatch(db, matchId)).game.result).toBe("Summit Foxes won");
  const finalBall = await db.ball.findUniqueOrThrow({ where: { matchId_seq: { matchId, seq: 3 } } });
  const jobs = await db.job.findMany({
    where: { sourceId: finalBall.id }, orderBy: { kind: "asc" },
  });
  expect(jobs.map((job) => job.kind)).toEqual(["commentary", "settlement", "summary"]);
  expect(await db.over.findFirst({ where: { gameId, innings: 2 } }))
    .toMatchObject({ state: "complete", runs: 2 });

  const previousGame = (await readMatch(db, matchId)).game;
  const opening = { ...wide(nextId), previousGame };
  const stale = (await acquireLease(db, matchId, "sim"))!;
  const current = (await acquireLease(db, matchId, "sim"))!;
  expect(await commitDelivery(db, stale, opening)).toBeNull();
  const invalid = { ...opening, ball: { ...opening.ball, attempt: 2 } };
  await expect(commitDelivery(db, current, invalid)).rejects.toThrow("Unexpected over");
  expect((await readMatch(db, matchId)).snapshot).toMatchObject({ gameId, seq: 3 });
  expect(await db.game.count({ where: { matchId } })).toBe(1);
  const openingBall = await commitDelivery(db, current, opening);
  expect(openingBall).toMatchObject({ gameId: nextId, seq: 4 });
  expect((await readMatch(db, matchId)).snapshot).toMatchObject({ gameId: nextId, seq: 4 });
  expect(await db.game.count({ where: { matchId } })).toBe(2);
  expect(await db.game.findUnique({ where: { id: gameId } })).toMatchObject({
    score: chase.ball.score, endedAt: finalBall.timestamp, result: "Summit Foxes won",
  });
  const replay = await readBalls(db, matchId, 1, 3);
  expect(replay).toEqual([
    { ...last.ball, type: "ball", matchId, gameId, seq: 2 },
    { ...chase.ball, type: "ball", matchId, gameId, seq: 3 },
  ]);
  expect(await readBalls(db, matchId, 3, 4)).toEqual([openingBall!]);
});

test("the next over can start even when predictions were unavailable", async () => {
  const matchId = "no-predictions";
  await seedMatch(db, matchId);
  for (let attempt = 1; attempt <= 6; attempt++) {
    const lease = (await acquireLease(db, matchId, "sim"))!;
    const delivery = wide(lease.gameId);
    delivery.predictionTarget = null;
    if (attempt === 6) delivery.end = "over";
    delivery.ball.attempt = attempt;
    delivery.ball.extras.wides = 0;
    delivery.ball.score.runs = 0;
    delivery.ball.score.legalBalls = attempt;
    await commitDelivery(db, lease, delivery);
  }

  const next = (await acquireLease(db, matchId, "sim"))!;
  const second = wide(next.gameId);
  second.ball.over = 2;
  second.ball.score.legalBalls = 6;
  second.predictionTarget = null;
  expect(await commitDelivery(db, next, second)).toMatchObject({ over: 2, seq: 7 });
  expect(await readBalls(db, matchId, 0, 7)).toHaveLength(7);
});
