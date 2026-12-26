import { expect, jest, test } from "bun:test";
import type { PrismaClient } from "@prisma/client";
import { startSettlement } from "@/lib/server/settlement";
import { startSummaries } from "@/lib/server/summary";

async function flush() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

test("empty settlement and summary queues stay cheap for an awake minute", async () => {
  jest.useFakeTimers();
  let reads = 0;
  let claims = 0;
  const db = {
    job: { findFirst: async () => { reads++; return null; } },
    $runCommandRaw: async () => { claims++; return { ok: 1, value: null }; },
  } as unknown as PrismaClient;
  const stop = startSettlement(db);
  const summaries = startSummaries(db, () => {});
  try {
    await flush();
    for (let i = 0; i < 60; i++) {
      jest.advanceTimersByTime(1000);
      await flush();
    }
    expect({ reads, claims }).toEqual({ reads: 21, claims: 5 });
  } finally {
    await Promise.all([stop(), summaries()]);
    jest.useRealTimers();
  }
});

test("a burst during a claim schedules one follow-up and shutdown waits for it", async () => {
  jest.useFakeTimers();
  const hints = new EventTarget();
  const first = Promise.withResolvers<null>();
  const second = Promise.withResolvers<null>();
  let reads = 0;
  const db = {
    job: { findFirst: () => ++reads === 1 ? first.promise : second.promise },
  } as unknown as PrismaClient;
  const stop = startSettlement(db, undefined, hints);
  try {
    for (let i = 0; i < 100; i++) hints.dispatchEvent(new Event("settlement"));
    jest.advanceTimersByTime(6000);
    expect(reads).toBe(1);
    first.resolve(null);
    await flush();
    jest.advanceTimersByTime(1);
    expect(reads).toBe(2);
    let done = false;
    const stopped = stop().then(() => { done = true; });
    await flush();
    expect(done).toBe(false);
    second.resolve(null);
    await stopped;
    hints.dispatchEvent(new Event("settlement"));
    jest.advanceTimersByTime(6000);
    expect(reads).toBe(2);
  } finally {
    first.resolve(null);
    second.resolve(null);
    await stop();
    jest.useRealTimers();
  }
});
