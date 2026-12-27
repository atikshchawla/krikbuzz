import { spawn } from "node:child_process";
import { once } from "node:events";
import { delayMongo } from "./delayed-mongo.mjs";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Only the binary is cached. Each run owns a fresh temporary data directory.
const replica = await MongoMemoryReplSet.create({
  binary: { version: "8.0.40" },
  replSet: { count: 1, ip: "127.0.0.1" },
});

async function runCommand(url, command, ...args) {
  // Keep the event loop free to drain mongod output during index creation.
  const child = spawn(command, args, {
    env: { ...process.env, DATABASE_URL: url, LOCAL_TEST_DATABASE_URL: url },
    stdio: "inherit",
    windowsHide: true,
  });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

const runAt = (url, ...args) => runCommand(url, "bun", ...args);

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
  if (process.argv.includes("--live")) {
    const stress = process.argv.includes("--stress");
    await run("build", "tests/performance/live.ts", stress ? "tests/performance/hub.ts" : "runtime/hub.ts",
      "--target=node", "--packages=external", "--outdir=build/live", "--entry-naming=[name].mjs");
    await runCommand(url, process.execPath, "build/live/live.mjs", ...(stress ? ["--stress"] : []));
  } else if (process.argv.includes("--retention")) await run("test", "./tests/storage");
  else if (process.argv.includes("--archive")) await run("test", "./tests/archive", "./tests/integration/indexes.test.ts");
  else if (process.argv.includes("--latency")) await testLatency(url);
  else await run("test", "./tests/integration");
} finally {
  await replica.stop();
}
