import { RedisClient } from "bun";
import { readConfig } from "../lib/server/config";

async function probe() {
  const { REDIS_URL } = readConfig({ REDIS_URL: process.env.REDIS_URL });
  if (!REDIS_URL) throw new Error("Missing REDIS_URL");
  const connect = () => new RedisClient(REDIS_URL, {
    connectionTimeout: 5000, autoReconnect: false,
  });
  const publisher = connect();
  const subscribers = [connect(), connect()];
  const channel = "krikbuzz:probe:" + crypto.randomUUID();
  const payload = crypto.randomUUID();
  const started = performance.now();
  try {
    const receipts = subscribers.map(() => Promise.withResolvers<void>());
    await Promise.all(subscribers.map((client, index) =>
      client.subscribe(channel, (message) => {
        if (message === payload) receipts[index].resolve();
      }),
    ));
    const count = await publisher.publish(channel, payload);
    if (count !== 2) throw new Error("Unexpected subscriber count");
    await Promise.all(receipts.map((receipt) => receipt.promise));
    await Promise.all(subscribers.map((client) => client.unsubscribe(channel)));
    console.log(JSON.stringify({
      subscribers: count, published: 1, payloadBytes: Buffer.byteLength(payload),
      elapsedMs: Math.round(performance.now() - started),
    }));
  } finally {
    for (const client of [...subscribers, publisher]) client.close();
  }
}

const timeout = setTimeout(() => {
  console.error("Redis TLS probe failed");
  process.exit(1);
}, 10_000);
try {
  await probe();
} catch {
  console.error("Redis TLS probe failed");
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
}
