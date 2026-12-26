import { expect, test } from "bun:test";
import { ObjectId } from "bson";
import { readMatch, seedMatch } from "@/lib/server/db/match";
import { readPredictions, submitPrediction } from "@/lib/server/predictions";
import { deliver } from "@/lib/server/simulator";
import { settleOver, startSettlement } from "@/lib/server/settlement";
import { testDatabase } from "./database";

const db = testDatabase();
const otherWriter = testDatabase();
const fan = () => new ObjectId().toHexString();

async function fixture() {
  const id = crypto.randomUUID();
  await seedMatch(db, id);
  const { snapshot } = await readMatch(db, id);
  const target = snapshot.predictionTarget!;
  return { id, target, pick: { ...target, bucket: "6-10" as const } };
}

test("concurrent picks save one immutable bucket per fan and hide it from other viewers", async () => {
  const { id, target, pick } = await fixture();
  const user = fan();
  const results = await Promise.all([
    submitPrediction(db, id, user, pick),
    submitPrediction(otherWriter, id, user, { ...pick, bucket: "11+" }),
  ]);
  expect(results.toSorted()).toEqual(["accepted", "duplicate"]);
  expect(await readPredictions(db, id, user)).toMatchObject({
    target, bucket: results[0] === "accepted" ? pick.bucket : "11+",
  });
  expect(await readPredictions(db, id, fan())).toMatchObject({ target, bucket: null });
});

test("even a still-advertised over must be open and unstarted", async () => {
  const { id, target, pick } = await fixture();
  const user = fan();
  expect(await submitPrediction(db, id, user, { ...pick, gameId: "previous" })).toBe("locked");
  expect(await submitPrediction(db, id, user, { ...pick, over: 2 })).toBe("locked");
  await db.over.updateMany({ where: target, data: { state: "locked" } });
  expect(await submitPrediction(db, id, user, pick)).toBe("locked");
  await db.over.updateMany({ where: target, data: { state: "open", attempts: 1 } });
  expect(await submitPrediction(db, id, user, pick)).toBe("locked");
  expect(await readPredictions(db, id, user)).toMatchObject({ target: null, bucket: null });
});

test("a first wide or no-ball racing two picks locks the over without losing the delivery", async () => {
  for (const extra of [{ wides: 1 }, { noBalls: 1 }]) {
    const { id, pick } = await fixture();
    const user = fan();
    const [ball, first, second] = await Promise.all([
      deliver(db, id, "sim", extra),
      submitPrediction(db, id, user, pick),
      submitPrediction(otherWriter, id, user, pick),
    ]);
    expect(ball).toMatchObject({ seq: 1, score: { legalBalls: 0 } });
    const accepted = [first, second].filter((v) => v === "accepted").length;
    expect(accepted).toBeLessThanOrEqual(1);
    expect(await submitPrediction(db, id, fan(), pick)).toBe("locked");
    const view = await readPredictions(db, id, user);
    expect(view?.target).toMatchObject({ over: 2 });
    expect(view?.recent).toHaveLength(accepted);
  }
});

test("two workers and a replay award each fan once on a full over including extras", async () => {
  const { id, pick, target } = await fixture();
  const users = [fan(), fan(), fan()];
  const buckets = ["0-5", "6-10", "11+"] as const;
  for (const [index, user] of users.entries()) {
    expect(await submitPrediction(db, id, user, { ...pick, bucket: buckets[index] })).toBe("accepted");
  }
  for (const outcome of [{ wides: 1 }, { noBalls: 1, batRuns: 4 }, { byes: 1 }, { legByes: 4 }, {}, {}, {}, {}]) {
    await deliver(db, id, "sim", outcome);
  }
  const { id: sourceId } = await db.ball.findUniqueOrThrow({
    where: { matchId_seq: { matchId: id, seq: 8 } },
  });
  await db.$disconnect();
  const results = await Promise.all([settleOver(db, sourceId), settleOver(otherWriter, sourceId)]);
  expect(results.filter(Boolean)).toEqual([target.gameId]);
  expect(await settleOver(db, sourceId)).toBeNull();
  for (const [index, userId] of users.entries()) {
    const points = [0, 3, 10][index];
    expect(await readPredictions(db, id, userId)).toMatchObject({
      recent: [{ innings: 1, over: 1, bucket: buckets[index], points, runs: 11, state: "complete" }],
    });
    expect(await db.standing.findFirst({ where: { gameId: target.gameId, userId } })).toMatchObject({ points });
  }
});

const restartTimeoutMs = 20_000;

test("restart settles a partial all-out and a wide-only chase, skips void picks and starts a fresh game", async () => {
  const { id, pick, target } = await fixture();
  const userId = fan();
  for (let i = 0; i < 10; i++) {
    await deliver(db, id, "sim", { dismissal: "bowled" });
    if (i === 0 || i === 6) {
      expect(await submitPrediction(db, id, userId, { ...pick, over: i === 0 ? 2 : 3 })).toBe("accepted");
    }
  }
  expect(await submitPrediction(db, id, userId, { ...pick, innings: 2, bucket: "0-5" })).toBe("accepted");
  await deliver(db, id, "sim", { wides: 1 });
  expect(await readPredictions(db, id, userId)).toMatchObject({
    recent: [
      { innings: 2, over: 1, state: "complete", points: null },
      { innings: 1, over: 3, state: "void", points: null },
      { innings: 1, over: 2, state: "complete", points: null },
    ],
  });
  const next = (await readMatch(db, id)).snapshot.predictionTarget!;
  expect(next).toMatchObject({ innings: 1, over: 1 });
  expect(await submitPrediction(db, id, userId, pick)).toBe("locked");
  expect(await submitPrediction(db, id, userId, { ...next, bucket: "11+" })).toBe("accepted");
  await deliver(db, id, "sim", {});
  await db.$disconnect();

  const done = Promise.withResolvers<void>();
  let notifications = 0;
  const stop = startSettlement(db, (gameId) => {
    if (gameId === target.gameId && ++notifications === 3) done.resolve();
  });
  // The gateway normally keeps the event loop alive. On Windows, Bun can
  // stall with only the worker's unref'ed timers and a pending promise.
  const deadline = setTimeout(() => {
    done.reject(new Error(`Received ${notifications} of 3 settlement notifications`));
  }, restartTimeoutMs);
  try {
    await done.promise;
  } finally {
    clearTimeout(deadline);
    await stop();
  }
  expect(await db.standing.findMany({ where: { userId } })).toMatchObject([
    { gameId: target.gameId, points: 13 },
  ]);
  expect(await db.prediction.findFirst({ where: { ...target, over: 3, userId } }))
    .toMatchObject({ points: null });
  expect(await readPredictions(db, id, userId)).toMatchObject({
    target: { gameId: next.gameId, innings: 1, over: 2 }, bucket: null,
  });
}, restartTimeoutMs);

test("a burst of 50 fans can pick the same over without crowding out each other", async () => {
  const { id, pick } = await fixture();
  const users = Array.from({ length: 50 }, fan);
  const results = await Promise.all([
    ...users.map((user) => submitPrediction(db, id, user, pick)),
    submitPrediction(db, id, users[0], pick),
    submitPrediction(db, id, fan(), { ...pick, gameId: "stale" }),
  ]);
  expect(results.filter((v) => v === "accepted")).toHaveLength(50);
  expect(results.slice(-2)).toEqual(["duplicate", "locked"]);
});
