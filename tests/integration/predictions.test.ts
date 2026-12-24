import { expect, test } from "bun:test";
import { ObjectId } from "bson";
import { readMatch, seedMatch } from "@/lib/server/db/match";
import { readPredictions, submitPrediction } from "@/lib/server/predictions";
import { deliver } from "@/lib/server/simulator";
import { testDatabase } from "./database";

const db = testDatabase();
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
    submitPrediction(db, id, user, { ...pick, bucket: "11+" }),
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
      submitPrediction(db, id, user, pick),
    ]);
    expect(ball).toMatchObject({ seq: 1, score: { legalBalls: 0 } });
    expect([first, second].filter((v) => v === "accepted").length).toBeLessThanOrEqual(1);
    expect(await submitPrediction(db, id, fan(), pick)).toBe("locked");
    expect(await readPredictions(db, id)).toMatchObject({ target: { over: 2 } });
  }
});
