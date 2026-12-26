import { expect, test } from "bun:test";
import { readBalls, seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { testDatabase } from "../integration/database";

const db = testDatabase();

test("writes finish within 700 ms across over, innings and game boundaries", async () => {
  const id = "latency";
  await seedMatch(db, id);
  const events = [];
  const writes = [];
  const ticks = [];
  // A wicket every ball closes the first innings at 1.4. A single wins the chase.
  for (let seq = 1; seq <= 12; seq++) {
    const outcome = seq <= 10 ? { dismissal: "bowled" } : { batRuns: 1 };
    const started = Date.now();
    const ball = await deliver(db, id, "sim", outcome);
    const committed = Date.now();
    if (!ball) throw new Error("Missed delivery");
    expect(ball.seq).toBe(seq);
    const timestamp = Date.parse(ball.timestamp);
    expect(timestamp).toBeGreaterThanOrEqual(started);
    writes.push(committed - timestamp);
    ticks.push(committed - started);
    events.push(ball);
  }
  console.log("Pre-write to return (ms)", writes);
  console.log("Tick to return including lease and reads (ms)", ticks);
  expect(await readBalls(db, id, 0, 12)).toEqual(events);
  expect(events[6]).toMatchObject({ over: 2, attempt: 1 });
  expect(events[10].innings).toBe(2);
  expect(events[11].gameId).not.toBe(events[10].gameId);
  expect(Math.max(...writes)).toBeLessThan(700);
}, 45_000);
