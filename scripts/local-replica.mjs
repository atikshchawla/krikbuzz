import { execFileSync } from "node:child_process";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Only the binary is cached. Each run owns a fresh temporary data directory.
const replica = await MongoMemoryReplSet.create({
  binary: { version: "8.0.40" },
  replSet: { count: 1, ip: "127.0.0.1" },
});

try {
  const url = replica.getUri("krikbuzz_test");
  const options = {
    env: { ...process.env, DATABASE_URL: url, LOCAL_TEST_DATABASE_URL: url },
    stdio: "inherit",
    windowsHide: true,
  };
  execFileSync("bun", ["run", "prisma", "db", "push", "--skip-generate"], options);
  execFileSync("bun", ["test", "./tests/integration"], options);
} catch (error) {
  process.exitCode = error.status || 1;
} finally {
  await replica.stop();
}
