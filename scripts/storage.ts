import type { Prisma, PrismaClient } from "@prisma/client";
import { getDb } from "../lib/server/db/client";

function bytes(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("Invalid storage statistics");
  }
  return value;
}

const jobAgeDays = 30;
const day = 86_400_000;
const outputs = [
  { kind: "commentary", from: "Commentary", fields: { ballId: "$ball._id" } },
  { kind: "summary", from: "Summary", fields: { gameId: "$ball.gameId", innings: "$ball.innings" } },
  { kind: "settlement", from: "Over", fields: {
    gameId: "$ball.gameId", innings: "$ball.innings", over: "$ball.over",
  } },
];

function ids(rows: unknown) {
  return (rows as { _id: { $oid: string } }[]).map(row => row._id.$oid);
}

// Use server time and scalar BSON dates. Missing/null completion means pending.
function olderThan(field: string, days: number) {
  return { $expr: { $and: [
    { $eq: [{ $type: field }, "date"] },
    { $lt: [field, { $subtract: ["$$NOW", days * day] }] },
  ] } };
}

async function completed(tx: Prisma.TransactionClient, batch: number) {
  const selected: string[] = [];
  for (const { kind, from, fields } of outputs) {
    if (selected.length === batch) break;
    const conditions: Prisma.InputJsonObject[] = Object.keys(fields).map(key => ({
      $eq: ["$" + key, "$$" + key],
    }));
    if (kind === "settlement") {
      conditions.push({ $eq: ["$state", "complete"] }, { $eq: [{ $type: "$settledAt" }, "date"] });
    }
    const rows = await tx.job.aggregateRaw({ pipeline: [
      { $match: { kind, leaseOwner: null, leaseUntil: null, ...olderThan("$completedAt", jobAgeDays) } },
      { $set: { ballId: { $convert: { input: "$sourceId", to: "objectId", onError: null } } } },
      { $lookup: { from: "Ball", localField: "ballId", foreignField: "_id", as: "ball" } },
      { $unwind: "$ball" },
      { $lookup: { from, let: fields, pipeline: [
        { $match: { $expr: { $and: conditions } } }, { $project: { _id: 1 } },
      ], as: "result" } },
      { $match: { "result.0": { $exists: true } } },
      { $limit: batch - selected.length },
      { $project: { _id: 1 } },
    ] });
    selected.push(...ids(rows));
  }
  return selected;
}

function prune(db: PrismaClient, batch: number, apply: boolean) {
  // A concurrent update to a selected document causes a transaction conflict.
  return db.$transaction(async tx => {
    const jobs = await completed(tx, batch);
    const sessions = ids(await tx.session.aggregateRaw({ pipeline: [
      { $match: olderThan("$expiresAt", 0) }, { $limit: batch }, { $project: { _id: 1 } },
    ] }));
    return {
      jobs: { selected: jobs.length, deleted: apply && jobs.length
        ? (await tx.job.deleteMany({ where: { id: { in: jobs } } })).count : 0 },
      sessions: { selected: sessions.length, deleted: apply && sessions.length
        ? (await tx.session.deleteMany({ where: { id: { in: sessions } } })).count : 0 },
    };
  });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const options = args.filter(arg => arg !== "--apply");
  if (options.length > 1 || args.length !== options.length + Number(apply) ||
      (options.length && !/^--batch=([1-9][0-9]?|100)$/.test(options[0]))) {
    console.error("Usage: bun scripts/storage.ts [--batch=1..100] [--apply]");
    process.exitCode = 2;
    return;
  }
  const batch = options.length ? Number(options[0].slice(8)) : 100;
  const db = getDb();
  try {
    const stats = await db.$runCommandRaw({ dbStats: 1, scale: 1 });
    const balls = await db.$runCommandRaw({ collStats: "Ball", scale: 1 });
    console.log(JSON.stringify({
      mode: apply ? "apply" : "dry-run", batch, jobAgeDays,
      dataBytes: bytes(stats.dataSize),
      indexBytes: bytes(stats.indexSize),
      allocatedDataBytes: bytes(stats.storageSize),
      estimatedBallBytesPerDay: balls.count === 0 ? 0 : bytes(balls.avgObjSize) * (day / 2500),
      ...await prune(db, batch, apply),
    }));
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error("Storage operation failed. Check configuration, permissions and replica health. Recheck before retrying.");
  process.exitCode = 1;
});
