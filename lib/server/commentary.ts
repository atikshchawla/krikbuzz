import type { PrismaClient } from "@prisma/client";
import { ObjectId } from "bson";
import type { LiveEvent } from "../contracts";
import { feedSize } from "../live-feed";
import { generateText, model } from "./ai";
import { describeDelivery, writeLines } from "./commentary-lines";

type Line = Extract<LiveEvent, { type: "commentary" }>;
type Publish = (line: Line) => void;

export async function readCommentary(db: PrismaClient, matchId: string): Promise<Line[]> {
  const balls = await db.ball.findMany({
    where: { matchId }, orderBy: { seq: "desc" }, take: feedSize, select: { id: true, seq: true },
  });
  const rows = await db.commentary.findMany({
    where: { ballId: { in: balls.map((ball) => ball.id) } }, select: { ballId: true, text: true },
  });
  const lines = new Map(rows.map((row) => [row.ballId, row.text]));
  return balls.reverse().flatMap(({ seq, id }) => {
    const text = lines.get(id);
    return text ? [{ type: "commentary" as const, matchId, ballSeq: seq, text }] : [];
  });
}

async function claim(db: PrismaClient, owner: string, now: Date) {
  // Mongo null includes optional fields omitted by the delivery writer.
  const filter = {
    kind: "commentary", completedAt: null, retryAt: { $lte: { $date: now.toISOString() } },
    $or: [{ leaseUntil: null }, { leaseUntil: { $lte: { $date: now.toISOString() } } }],
  };
  const page = (limit: number, direction: number) => db.job.findRaw({
    filter, options: { sort: { retryAt: direction }, limit, projection: { _id: 1 } },
  });
  const rows = await page(12, -1) as unknown as { _id: { $oid: string } }[];
  if (rows.length === 12) {
    const oldest = await page(4, 1) as unknown as typeof rows;
    rows.splice(8, 4, ...oldest);
  }
  if (!rows.length) return [];
  const ids = rows.map((row) => row._id);
  const result = await db.$runCommandRaw({
    update: "Job", updates: [{
      q: { ...filter, _id: { $in: ids } }, multi: true,
      u: { $set: { leaseOwner: owner, leaseUntil: { $date: new Date(+now + 30_000).toISOString() } } },
    }],
  });
  if (!result.n || result.writeErrors || result.writeConcernError) return [];
  return db.job.findMany({ where: { id: { in: ids.map((id) => id.$oid) }, leaseOwner: owner } });
}

export async function runCommentary(
  db: PrismaClient, publish: Publish, generate = generateText, clock = Date.now,
) {
  const owner = crypto.randomUUID();
  const now = new Date(clock());
  const jobs = await claim(db, owner, now);
  if (!jobs.length) return;
  const balls = await db.ball.findMany({
    where: { id: { in: jobs.map((job) => job.sourceId) } }, orderBy: { seq: "asc" },
  });
  const facts = new Map(balls.map((ball) => [ball.id, describeDelivery(ball)]));
  const distinct = new Map([...facts.values()].map((input) => [input.key, input]));
  const cache = await db.commentaryTemplate.findMany({ where: { id: { in: [...distinct.keys()] } } });
  const lines = new Map(cache.map((row) => [row.id, row.text]));
  for (const row of cache) if (row.text || row.retryAt > now) distinct.delete(row.id);
  if (distinct.size) {
    const written = await writeLines([...distinct.values()], generate).catch(() => new Map<string, string>());
    for (const id of distinct.keys()) lines.set(id, written.get(id) ?? null);
  }

  const events: Line[] = [];
  const completedAt = new Date(clock());
  const inserts = balls.flatMap((ball) => {
    const text = lines.get(facts.get(ball.id)!.key);
    if (!text) return [];
    events.push({ type: "commentary", matchId: ball.matchId, ballSeq: ball.seq, text });
    return [{ ballId: ball.id, text, model, createdAt: completedAt }];
  });

  // Keep the template writes under the same fence as the public lines.
  // Abort the transaction if even one lease expired or changed hands.
  await db.$transaction(async (tx) => {
    const updates = jobs.map(({ id, sourceId, attempts }) => {
      const done = inserts.some((item) => item.ballId === sourceId);
      const delay = attempts >= 3 ? 3_600_000 : 60_000 * 2 ** attempts;
      const fields = done ? { completedAt: { $date: completedAt.toISOString() } }
        : { retryAt: { $date: new Date(+completedAt + delay).toISOString() } };
      return {
        q: { _id: { $oid: id }, leaseOwner: owner, leaseUntil: { $gt: { $date: completedAt.toISOString() } } },
        u: { $set: { ...fields, leaseOwner: null, leaseUntil: null }, $inc: { attempts: 1 } },
      };
    });
    const result = await tx.$runCommandRaw({ update: "Job", updates });
    if (result.n !== jobs.length || result.writeErrors || result.writeConcernError) {
      throw new Error("Commentary lease lost");
    }
    if (distinct.size) {
      const retryAt = { $date: new Date(+completedAt + 60_000).toISOString() };
      const templates = [...distinct.keys()].map((id) => {
        const text = lines.get(id);
        return {
          q: { _id: id }, upsert: true,
          u: { $set: text ? { text, retryAt } : { retryAt } },
        };
      });
      const saved = await tx.$runCommandRaw({ update: "CommentaryTemplate", updates: templates });
      if (saved.n !== templates.length || saved.writeErrors || saved.writeConcernError) {
        throw new Error("Commentary cache unavailable");
      }
    }
    if (inserts.length) await tx.commentary.createMany({ data: inserts });
  });
  for (const event of events) publish(event);
  return { completed: inserts.length, distinctRequests: distinct.size };
}

export async function commentaryStats(db: PrismaClient) {
  const rows = await db.job.aggregateRaw({ pipeline: [
    { $match: { kind: "commentary", completedAt: null } },
    { $group: { _id: null, missing: { $sum: 1 }, oldest: { $min: "$_id" } } },
  ] }) as unknown as { missing: number; oldest: { $oid: string } }[];
  const first = rows[0];
  const age = first ? Date.now() - new ObjectId(first.oldest.$oid).getTimestamp().getTime() : 0;
  return { missing: first?.missing ?? 0, oldestSeconds: Math.max(0, Math.floor(age / 1000)) };
}

export function startCommentary(db: PrismaClient, publish: Publish, generate = generateText) {
  let pending: Promise<void> | undefined;
  let reportAt = 0;
  let completed = 0;
  let inputs = 0;
  async function tick() {
    const batch = await runCommentary(db, publish, generate);
    if (batch) {
      completed += batch.completed;
      inputs += batch.distinctRequests;
    }
    if (Date.now() >= reportAt) {
      reportAt = Date.now() + 300_000;
      console.log(JSON.stringify({ commentary: { ...await commentaryStats(db), completed, inputs } }));
      completed = inputs = 0;
    }
  }
  const timer = setInterval(() => {
    if (pending) return;
    pending = tick().catch(() => console.error("Commentary batch deferred"))
      .finally(() => { pending = undefined; });
  }, 3000).unref();
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
