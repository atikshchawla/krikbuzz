import { spawn } from "node:child_process";
import { once } from "node:events";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Only the binary is cached. Each run owns a fresh temporary data directory.
const replica = await MongoMemoryReplSet.create({
  binary: { version: "8.0.40" },
  replSet: { count: 1, ip: "127.0.0.1" },
});

async function run(...args) {
  const url = replica.getUri("krikbuzz_test");
  // Keep the event loop free to drain mongod output during index creation.
  const child = spawn("bun", args, {
    env: { ...process.env, DATABASE_URL: url, LOCAL_TEST_DATABASE_URL: url },
    stdio: "inherit",
    windowsHide: true,
  });
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error(`bun ${args.join(" ")} failed`);
}

try {
  await run("run", "prisma", "validate");
  await run("run", "db:smoke");
  await run("run", "prisma", "db", "push", "--skip-generate");
  await run("run", "db:seed");
  await run("run", "db:smoke");
  await run("test", "./tests/integration");
} finally {
  await replica.stop();
}
