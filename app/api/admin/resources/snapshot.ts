import { requireAdmin } from "@/lib/server/auth";
import { dailyUsage } from "@/lib/server/ai";
import { chatUsage } from "@/lib/server/chat-limit";
import { readFanout } from "@/lib/server/resource-ipc";
import { getDb } from "@/lib/server/db/client";

async function currentMatch() {
  const db = getDb();
  const match = await db.match.findUnique({
    where: { id: "demo" }, select: { seq: true, leaseUntil: true },
  });
  if (!match) return null;
  const ball = match.seq ? await db.ball.findUnique({
    where: { matchId_seq: { matchId: "demo", seq: match.seq } }, select: { timestamp: true },
  }).catch(() => null) : null;
  return { seq: match.seq, leaseActive: match.leaseUntil > new Date(), lastBall: ball?.timestamp.toISOString() ?? null };
}

async function pendingJobs() {
  // Mongo null includes missing completion fields. Stop after the first overflow.
  const rows = await getDb().job.aggregateRaw({
    pipeline: [
      { $match: { kind: "commentary", completedAt: null } },
      { $limit: 101 }, { $count: "count" },
    ],
    options: { maxTimeMS: 1000 },
  });
  if (!Array.isArray(rows)) return null;
  const count = rows.length ? rows[0]?.count : 0;
  if (!Number.isSafeInteger(count) || count < 0) return null;
  return { count: Math.min(100, count), more: count > 100 };
}

async function storageUsage() {
  const { dataSize, indexSize } = await getDb().$runCommandRaw({ dbStats: 1, scale: 1, maxTimeMS: 1000 });
  if (typeof dataSize !== "number" || !Number.isSafeInteger(dataSize) || dataSize < 0 ||
      typeof indexSize !== "number" || !Number.isSafeInteger(indexSize) || indexSize < 0) return null;
  return { dataBytes: dataSize, indexBytes: indexSize };
}

export async function adminResources(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const [ai, fanout, match, pendingCommentary, storage] = await Promise.all([
    dailyUsage(), readFanout(), currentMatch().catch(() => null),
    pendingJobs().catch(() => null), storageUsage().catch(() => null),
  ]);
  return {
    capturedAt: new Date().toISOString(), match, pendingCommentary, storage,
    ai, providerBilling: null, redis: { chat: chatUsage(), fanout },
  };
}
