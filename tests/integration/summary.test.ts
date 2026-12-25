import { expect, test } from "bun:test";
import type { SummaryEvent } from "@/lib/contracts";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { readSummaries, runSummary } from "@/lib/server/summary";
import { model } from "@/lib/server/ai";
import { testDatabase } from "./database";

const db = testDatabase();

test("a delayed chase survives rollover, retries invalid output and publishes once across workers", async () => {
  await db.job.deleteMany({ where: { kind: "summary" } });
  const id = crypto.randomUUID();
  await seedMatch(db, id);
  for (let i = 0; i < 10; i++) await deliver(db, id, "sim", { dismissal: "bowled" });
  const chase = (await deliver(db, id, "sim", { wides: 1 }))!;
  const reset = (await deliver(db, id, "sim", {}))!;
  const events: SummaryEvent[] = [];
  let now = Date.now() + 100;
  let calls = 0;
  const tick = () => runSummary(db, event => events.push(event), async ({ purpose }) => {
    expect(purpose).toBe("summary");
    calls++;
    return calls === 1 ? '["score:a","length:a","999 runs"]' : '["score:a","length:b","result:a"]';
  }, () => now);
  await tick();
  expect(events).toEqual([]);
  await tick();
  await tick();
  expect(calls).toBe(2);
  expect(events).toMatchObject([{ innings: 1, gameId: chase.gameId }]);
  now += 61_000;
  await Promise.all([tick(), tick()]);
  expect(calls).toBe(3);
  expect(events).toHaveLength(2);
  const saved = await db.summary.findUniqueOrThrow({ where: { gameId_innings: { gameId: chase.gameId, innings: 2 } } });
  expect(saved.model).toBe(model);
  expect(saved.highlights.map(item => item.ballSeqs)).toEqual([[11], [11], [11]]);
  expect(await readSummaries(db, id)).toEqual({ gameId: reset.gameId, previousGameId: chase.gameId, summaries: events.toReversed() });
}, 20000);

test("a late model response cannot publish after another worker reclaimed the lease", async () => {
  await db.job.deleteMany({ where: { kind: "summary" } });
  const id = crypto.randomUUID();
  await seedMatch(db, id);
  for (let i = 0; i < 10; i++) await deliver(db, id, "sim", { dismissal: "bowled" });
  const events: SummaryEvent[] = [];
  const publish = (event: SummaryEvent) => events.push(event);
  const started = Promise.withResolvers<void>();
  const blocked = Promise.withResolvers<string>();
  let now = Date.now() + 100;
  const old = runSummary(db, publish, async () => {
    started.resolve();
    return blocked.promise;
  }, () => now);
  await started.promise;
  now += 31_000;
  await runSummary(db, publish, async () => '["score:a","wicket:b","result:b"]', () => now);
  blocked.resolve('["score:b","length:b","result:a"]');
  await old;
  expect(events).toHaveLength(1);
  expect(events[0].highlights).toEqual(["Final score: 0/10.", "Over 1 brought the first wicket.", "Target set: 1."]);
  expect((await readSummaries(db, id))?.summaries).toEqual(events);
}, 20000);
