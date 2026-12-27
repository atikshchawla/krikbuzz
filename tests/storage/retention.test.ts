import { readBalls, readMatch, seedMatch } from "@/lib/server/db/match";
import { submitPrediction } from "@/lib/server/predictions";
import { settleOver } from "@/lib/server/settlement";
import { expect, test } from "bun:test";
import { deliver } from "@/lib/server/simulator";
import { testDatabase } from "../integration/database";

const db = testDatabase();

async function cli(...args: string[]) {
  const result = await Bun.$`bun --no-env-file scripts/storage.ts ${args}`.env({
    ...process.env, DATABASE_URL: process.env.LOCAL_TEST_DATABASE_URL!,
  }).quiet();
  return result.json();
}

test("reports database usage and delivery growth without pruning by default", async () => {
  await deliver(db, "demo", "sim", {});
  const user = await db.user.create({ data: { name: "Fan", email: "fan@example.test" } });
  const session = await db.session.create({
    data: { userId: user.id, tokenHash: "expired", expiresAt: new Date(0) },
  });
  for (const flag of ["--batch=0", "--batch=101", "--batch=1.5", "--apply", "--unknown"]) {
    await expect(cli("--apply", flag)).rejects.toMatchObject({ exitCode: 2 });
  }
  const report = await cli();
  expect(report.mode).toBe("dry-run");
  expect(report.dataBytes).toBeGreaterThan(0);
  expect(report.indexBytes).toBeGreaterThan(0);
  expect(report.estimatedBallBytesPerDay).toBeGreaterThan(0);
  expect(report.sessions).toEqual({ selected: 1, deleted: 0 });
  expect(await db.session.findUnique({ where: { id: session.id } })).toEqual(session);
});

test("one batch preserves pending, recent, leased and unsupported jobs and durable results", async () => {
  const matchId = "retention";
  await seedMatch(db, matchId);
  const { snapshot } = await readMatch(db, matchId);
  const target = snapshot.predictionTarget!;
  const user = await db.user.create({ data: { name: "Pick", email: "pick@example.test" } });
  await submitPrediction(db, matchId, user.id, { ...target, bucket: "0-5" });
  for (let i = 0; i < 6; i++) await deliver(db, matchId, "sim", {});
  const replay = await readBalls(db, matchId, 0, 6);
  const balls = await db.ball.findMany({ where: { matchId }, orderBy: { seq: "asc" } });
  const sourceId = balls[5].id;
  expect(await settleOver(db, sourceId)).toBe(target.gameId);
  const standings = await db.standing.findMany();
  expect(standings).toHaveLength(1);

  const old = new Date(0);
  await db.job.updateMany({ where: { sourceId, kind: "settlement" }, data: { completedAt: old } });
  await db.job.createMany({ data: [
    { sourceId, kind: "summary", completedAt: old },
    { sourceId, kind: "unknown", completedAt: old },
  ] });
  const summary = await db.summary.create({
    data: { gameId: target.gameId, innings: 1, highlights: [], model: "fixture" },
  });
  for (const [i, ball] of balls.slice(0, 4).entries()) {
    await db.job.updateMany({
      where: { kind: "commentary", sourceId: ball.id },
      data: { completedAt: i === 1 ? new Date() : old, leaseOwner: i === 2 ? "worker" : null },
    });
    if (i !== 3) await db.commentary.create({
      data: { ballId: ball.id, text: "dot", model: "fixture" },
    });
  }
  await db.session.createMany({ data: [
    { userId: user.id, tokenHash: "old", expiresAt: old },
    { userId: user.id, tokenHash: "older", expiresAt: old },
    { userId: user.id, tokenHash: "active", expiresAt: new Date(Date.now() + 86400000) },
  ] });
  const keep = (await db.job.findMany()).filter(job =>
    !(job.sourceId === sourceId && ["summary", "settlement"].includes(job.kind)) &&
    !(job.sourceId === balls[0].id && job.kind === "commentary"));
  expect((await cli()).jobs).toEqual({ selected: 3, deleted: 0 });
  const first = await cli("--apply", "--batch=1");
  expect(first.jobs.deleted).toBe(1);
  expect(first.sessions.deleted).toBe(1);
  const remaining = await cli("--apply");
  expect(remaining.jobs.deleted).toBe(2);
  expect(remaining.sessions.deleted).toBeGreaterThanOrEqual(1);
  expect(await cli("--apply")).toMatchObject({
    jobs: { selected: 0, deleted: 0 }, sessions: { selected: 0, deleted: 0 },
  });
  expect(await db.job.findMany()).toEqual(expect.arrayContaining(keep));
  expect(await db.job.count()).toBe(keep.length);
  expect(await db.session.findMany({ select: { tokenHash: true } })).toEqual([{ tokenHash: "active" }]);
  expect(await readBalls(db, matchId, 0, 6)).toEqual(replay);
  expect(await db.commentary.count()).toBe(3);
  expect(await db.summary.findMany()).toEqual([summary]);
  expect(await settleOver(db, sourceId)).toBeNull();
  await db.job.create({ data: { sourceId, kind: "settlement", completedAt: null } });
  expect(await settleOver(db, sourceId)).toBeNull();
  expect(await db.standing.findMany()).toEqual(standings);
}, 15000);
