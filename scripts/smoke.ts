import { getDb } from "../lib/server/db/client";

async function smoke() {
  const url = URL.parse(process.env.DATABASE_URL ?? "");
  if (!url || !/^\/[a-zA-Z0-9_-]+_test$/.test(url.pathname)) {
    throw new Error("Requires a dedicated _test database");
  }
  const db = getDb();
  try {
    const { cursor } = await db.$runCommandRaw({ listCollections: 1, nameOnly: true });
    const { firstBatch } = cursor as { firstBatch: unknown[] };
    if (firstBatch.length) {
      console.log("Skipped smoke check because collections already exist");
      return;
    }

    const id = crypto.randomUUID();
    const rollback = new Error("Intentional rollback");
    try {
      await db.$transaction(async (tx) => {
        await tx.match.create({ data: { id, currentGameId: crypto.randomUUID() } });
        const saved = await tx.match.findUniqueOrThrow({ where: { id } });
        if (saved.seq !== 0) throw new Error("Unexpected initial cursor");
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
    if (await db.match.findUnique({ where: { id } })) throw new Error("Rollback failed");
    console.log("Transaction write, read and rollback verified");
  } finally {
    await db.$disconnect();
  }
}

smoke().catch(() => {
  console.error("Smoke check failed. Verify _test database, access and replica set.");
  process.exitCode = 1;
});
