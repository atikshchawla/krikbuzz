import { beforeEach, expect, test } from "bun:test";
import { deliver } from "@/lib/server/simulator";
import { seedMatch } from "@/lib/server/db/match";
import { runCommentary, readCommentary, commentaryStats } from "@/lib/server/commentary";
import { testDatabase } from "./database";

const db = testDatabase();
beforeEach(async () => {
  await db.job.deleteMany({ where: { kind: "commentary" } });
  await db.commentaryTemplate.deleteMany();
});

test("a blocked model leaves delivery live, then identical outcomes survive a restart without more inference", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  await deliver(db, matchId, "sim", {});
  const started = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<string>();
  const events: unknown[] = [];
  const publish = (event: unknown) => { events.push(event); };
  const pending = runCommentary(db, publish, async () => {
    started.resolve();
    return reply.promise;
  });
  await started.promise;
  expect(await deliver(db, matchId, "sim", {})).toMatchObject({ seq: 2 });
  expect(await readCommentary(db, matchId)).toEqual([]);
  let calls = 0;
  const offline = async () => { calls++; throw new Error("offline"); };
  reply.resolve('[{"id":1,"text":"A dot ball."}]');
  await pending;
  await runCommentary(db, publish, offline);
  await runCommentary(db, publish, offline);
  expect(calls).toBe(0);
  expect(events).toEqual([1, 2].map((ballSeq) => ({
    type: "commentary", matchId, ballSeq, text: "A dot ball.",
  })));
  expect(events).toEqual(await readCommentary(db, matchId));
});

test("a failed batch backs off, reuses one request for duplicates and recovers after an outage", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  for (const batRuns of [0, 4, 0]) await deliver(db, matchId, "sim", { batRuns });
  let now = Date.now() + 100;
  let calls = 0;
  const events: unknown[] = [];
  const tick = () => runCommentary(db, (line) => events.push(line), async ({ prompt }) => {
    calls++;
    if (calls <= 2) throw new Error("unavailable");
    return JSON.stringify(JSON.parse(prompt).map(({ id, alternatives }: { id: number; alternatives: string[] }) =>
      ({ id, text: alternatives.includes("Four!") ? "Four!" : "No run." })));
  }, () => now);
  await tick();
  now += 61_000;
  await tick();
  now += 61_000;
  await tick();
  expect(calls).toBe(2);
  expect(events).toEqual([]);
  now += 61_000;
  await tick();
  expect(calls).toBe(3);
  expect(events).toMatchObject([{ ballSeq: 1, text: "No run." }, { ballSeq: 2, text: "Four!" }, { ballSeq: 3 }]);
  expect(events).toEqual(await readCommentary(db, matchId));
});

test("on activation a bounded batch serves live play and makes progress on old jobs", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  for (let i = 0; i < 14; i++) await deliver(db, matchId, "sim", {});
  const events: number[] = [];
  let inputs = 0;
  await runCommentary(db, (line) => events.push(line.ballSeq), async ({ prompt }) => {
    inputs += JSON.parse(prompt).length;
    return '[{"id":1,"text":"No run."}]';
  });
  expect(events).toHaveLength(12);
  expect(events).toContain(1);
  expect(events).toContain(14);
  expect(inputs).toBe(1);
  expect(await commentaryStats(db)).toMatchObject({ missing: 2, oldestSeconds: expect.any(Number) });
}, 15_000);

test("an expired worker cannot overwrite the replacement's line or cached choice", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  await deliver(db, matchId, "sim", {});
  let now = Date.now() + 100;
  const events: string[] = [];
  const publish = ({ text }: { text: string }) => events.push(text);
  const started = Promise.withResolvers<void>();
  const delayed = Promise.withResolvers<string>();
  const old = runCommentary(db, publish, async () => {
    started.resolve();
    return delayed.promise;
  }, () => now);
  await started.promise;
  now += 31_000;
  await runCommentary(db, publish, async () => '[{"id":1,"text":"No run."}]', () => now);
  delayed.resolve('[{"id":1,"text":"A dot ball."}]');
  await expect(old).rejects.toThrow("lease lost");
  await deliver(db, matchId, "sim", {});
  await runCommentary(db, publish, async () => "[]", () => now);
  expect(events).toEqual(["No run.", "No run."]);
});
