import { afterAll } from "bun:test";
import { PrismaClient } from "@prisma/client";

export function testDatabase() {
  const url = process.env.LOCAL_TEST_DATABASE_URL;
  if (!url || !/^mongodb:\/\/127\.0\.0\.1:\d+\/krikbuzz_test\?/.test(url)) {
    throw new Error("Run bun run test:integration to start an isolated database");
  }
  const db = new PrismaClient({ datasourceUrl: url });
  afterAll(() => db.$disconnect());
  return db;
}
