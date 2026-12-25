import { expect, test } from "bun:test";
import { createChatLimiter } from "@/lib/server/chat-limit";

const port = process.env.REDIS_TEST_PORT;

test.skipIf(!port)("independent clients share five slots and recover one at a time", async () => {
  const url = "redis://127.0.0.1:" + Number(port);
  const a = createChatLimiter(url);
  const b = createChatLimiter(url);
  const fan = crypto.randomUUID();
  try {
    expect(await a.attempt(fan)).toBe(0);
    await Bun.sleep(2000);
    const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).attempt(fan)));
    expect(burst.filter((delay) => delay === 0)).toHaveLength(4);
    const retry = Math.max(...burst);
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(8000);
    expect(await b.attempt(crypto.randomUUID())).toBe(0);
    await Bun.sleep(retry + 50);
    expect(await b.attempt(fan)).toBe(0);
    expect(await a.attempt(fan)).toBeGreaterThan(0);
  } finally {
    a.close();
    b.close();
  }
}, 18_000);
