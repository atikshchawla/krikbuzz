import { getDb } from "../lib/server/db/client";
import { seedMatch } from "../lib/server/db/match";

const db = getDb();
try {
  await seedMatch(db);
  console.log("Demo match ready");
} catch {
  console.error("Seed failed. Check database configuration, schema and replica set.");
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
