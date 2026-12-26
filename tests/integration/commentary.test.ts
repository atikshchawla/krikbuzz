import { beforeEach, expect, test } from "bun:test";
import { createGenerator } from "@/lib/server/ai";
import { describeDelivery } from "@/lib/server/commentary-lines";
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

test("24 alternating dots and singles share one call and replay three wordings each", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  let calls = 0;
  const events: string[] = [];
  for (let batch = 0; batch < 2; batch++) {
    for (let i = 0; i < 12; i++) await deliver(db, matchId, "sim", { batRuns: i % 2 });
    await runCommentary(db, ({ text }) => events.push(text), async () => {
      calls++;
      return '[{"id":1,"picks":[1,2,4]},{"id":2,"picks":[1,2,4]}]';
    });
  }
  expect(calls).toBe(1);
  expect(events).toHaveLength(24);
  expect((await readCommentary(db, matchId)).map(({ text }) => text)).toEqual(events);
  for (const parity of [0, 1]) {
    const group = events.filter((_, i) => i % 2 === parity);
    expect(new Set(group).size).toBe(3);
    for (const line of new Set(group)) expect(group.filter((text) => text === line)).toHaveLength(4);
  }
}, 20_000);

for (const failure of ["timeout", "quota", "malformed"]) {
  test(failure + " keeps valid legacy lines, rejects wrong ones and cools down upgrades", async () => {
    const matchId = crypto.randomUUID();
    await seedMatch(db, matchId);
    const now = Date.now() + 10_000;
    const key = (batRuns: number) => describeDelivery({
      batRuns, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, wicket: null,
    }).key;
    await db.commentaryTemplate.createMany({ data: [0, 1].map((runs) => ({
      id: key(runs), text: "No run.", retryAt: new Date(0),
    })) });
    if (failure === "quota") await db.aiUsage.create({
      data: { id: "2032-01-01/commentary", reserved: 1200, requests: 60 },
    });
    let calls = 0;
    const generate = createGenerator(db, { account: "fixture", token: "dummy" }, async () => {
      calls++;
      if (failure === "timeout") throw new DOMException("Timed out", "TimeoutError");
      return Response.json({ success: true, result: { response: "[invalid" } });
    }, () => Date.parse(failure === "quota" ? "2032-01-01" : "2032-01-02"));
    const tick = () => runCommentary(db, () => {}, generate, () => now);
    await deliver(db, matchId, "sim", {});
    await deliver(db, matchId, "sim", { batRuns: 1 });
    expect(await tick()).toEqual({ completed: 1, distinctRequests: 2 });
    await deliver(db, matchId, "sim", {});
    expect(await tick()).toEqual({ completed: 1, distinctRequests: 0 });
    expect(calls).toBe(failure === "quota" ? 0 : 1);
    expect(await readCommentary(db, matchId)).toMatchObject([
      { ballSeq: 1, text: "No run." }, { ballSeq: 3, text: "No run." },
    ]);
    expect((await commentaryStats(db)).missing).toBe(1);

    await deliver(db, matchId, "sim", {});
    await runCommentary(db, () => {}, async () =>
      '[{"id":1,"picks":[1,2,3]},{"id":2,"picks":[1,2,3]}]', () => now + 61_000);
    expect((await readCommentary(db, matchId)).map(({ text }) => text)).toEqual([
      "No run.", "A single off the bat.", "No run.", "A dot ball.",
    ]);
  });
}
