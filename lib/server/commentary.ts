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

// Keep serialized pools invisible to older workers, which publish text verbatim.
const poolKey = (key: string) => "variants/v1/" + key;

function readPool(text: string | null | undefined, alternatives: string[]): string[] | undefined {
  if (!text) return;
  try {
    const pool = JSON.parse(text);
    if (Array.isArray(pool) && pool.length >= 1 && pool.length <= 3
      && new Set(pool).size === pool.length
      && pool.every((line) => alternatives.includes(line) && line.length <= 100)) return pool;
  } catch {
    // A corrupt entry is a cache miss.
  }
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
  const ids = [...distinct.keys()].flatMap((key) => [key, poolKey(key)]);
  const cache = await db.commentaryTemplate.findMany({ where: { id: { in: ids } } });
  const rows = new Map(cache.map((row) => [row.id, row]));
  const lines = new Map<string, string[]>();
  for (const [key, { alternatives }] of distinct) {
    const row = rows.get(poolKey(key));
    const pool = readPool(row?.text, alternatives);
    if (pool) {
      lines.set(key, pool);
      distinct.delete(key);
      continue;
    }
    const legacy = rows.get(key);
    if (legacy?.text && alternatives.includes(legacy.text) && legacy.text.length <= 100) {
      lines.set(key, [legacy.text]);
    }
    if ((row && row.retryAt > now) || (legacy && !legacy.text && legacy.retryAt > now)) {
      distinct.delete(key);
    }
  }
  const written = distinct.size
    ? await writeLines([...distinct.values()], generate).catch(() => new Map<string, string[]>())
    : new Map<string, string[]>();
  for (const [key, pool] of written) lines.set(key, pool);

  const events: Line[] = [];
  const completedAt = new Date(clock());
  const inserts = balls.flatMap((ball) => {
    const pool = lines.get(facts.get(ball.id)!.key);
    const text = pool?.[(ball.seq - 1) % pool.length];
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
        const text = JSON.stringify(written.get(id));
        return {
          q: { _id: poolKey(id) }, upsert: true,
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
