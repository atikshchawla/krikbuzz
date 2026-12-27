import { expect, test } from "bun:test";
import type { Redis } from "ioredis";
import { createFanout, type Batch } from "@/runtime/fanout";

test("one watched hour bounds publishes and both hubs still receive every batch", async () => {
  let now = 0;
  let publishes = 0;
  const received = [[], []] as number[][];
  const client = {
    status: "ready",
    async publish(channel: string, data: string) {
      publishes++;
      const batch: Batch = JSON.parse(data);
      hubs.forEach((hub, index) => {
        received[index].push(batch.serial);
        hub.acknowledge(batch.serial);
      });
      return 2;
    },
    disconnect() {},
  } as unknown as Redis;
  const fanout = createFanout(client, () => now);
  const hubs = received.map(rows => fanout.attach(batch => rows.push(batch.serial)));
  try {
    // Separate flushes for 1,440 deliveries and 1,200 commentary batches.
    for (now = 0; now < 3_600_000; now += 500) {
      for (const interval of [2500, 3000]) {
        if (now % interval) continue;
        fanout.publish({ type: "commentary", matchId: "demo", ballSeq: fanout.serial + 1, text: "Dot" });
        await Promise.resolve();
      }
    }
    const expected = Array.from({ length: 2640 }, (_, i) => i + 1);
    for (const serials of received) expect(serials).toEqual(expected);
    expect(publishes).toBe(375);
    expect(fanout.snapshot()).toMatchObject({
      publishAttempts: 375, pressureBatches: 2265, fallbackCopies: 0, status: "ready",
    });
    expect(fanout.fallbacks()).toBe(0);
  } finally {
    fanout.stop();
  }
});

test("rejected publish enters backoff and counts IPC copies separately", async () => {
  const client = {
    status: "ready",
    async publish() { throw Object.assign(new Error("hidden"), { name: "ReplyError" }); },
    disconnect() {},
  } as unknown as Redis;
  const fanout = createFanout(client);
  fanout.attach(() => {});
  fanout.attach(() => {});
  for (const ballSeq of [1, 2]) {
    fanout.publish({ type: "commentary", matchId: "hidden", ballSeq, text: "hidden" });
    await Promise.resolve();
    await Promise.resolve();
  }
  expect(fanout.snapshot()).toMatchObject({
    publishAttempts: 1, pressureBatches: 0, fallbackCopies: 4, status: "backoff",
  });
  expect(JSON.stringify(fanout.snapshot())).not.toContain("hidden");
  fanout.stop();
});
