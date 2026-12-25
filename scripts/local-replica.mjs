import { spawn } from "node:child_process";
import { once } from "node:events";
import { delayMongo } from "./delayed-mongo.mjs";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Only the binary is cached. Each run owns a fresh temporary data directory.
const replica = await MongoMemoryReplSet.create({
  binary: { version: "8.0.40" },
  replSet: { count: 1, ip: "127.0.0.1" },
});

async function runAt(url, ...args) {
  // Keep the event loop free to drain mongod output during index creation.
  const child = spawn("bun", args, {
    env: { ...process.env, DATABASE_URL: url, LOCAL_TEST_DATABASE_URL: url },
    stdio: "inherit",
    windowsHide: true,
  });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error(`bun ${args.join(" ")} failed`);
}

async function testLatency(url) {
  const delayMs = process.argv.includes("--stress") ? 90 : 55;
  const proxy = await delayMongo(url, delayMs);
  try {
    await runAt(proxy.url, "test", "./tests/performance");
  } finally {
    proxy.close();
  }
}

try {
  const url = replica.getUri("krikbuzz_test");
  const run = (...args) => runAt(url, ...args);
  await run("run", "prisma", "validate");
  await run("run", "db:smoke");
  await run("run", "prisma", "db", "push", "--skip-generate");
  await run("run", "db:seed");
  await run("run", "db:smoke");
  if (process.argv.includes("--latency")) await testLatency(url);
  else await run("test", "./tests/integration");
} finally {
  await replica.stop();
}
