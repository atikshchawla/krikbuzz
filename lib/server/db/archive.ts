import type { GameArchive, Prisma, PrismaClient } from "@prisma/client";
import { createHash } from "node:crypto";
import { isDeepStrictEqual, promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import type { BallEvent } from "@/lib/contracts";

const compress = promisify(gzip);
const expand = promisify(gunzip);
// Four completed games cover the 36-ball commentary feed even in short chases.
const keepGames = 4;
const maxBytes = 4 * 1024 * 1024;
const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
type Document = Prisma.InputJsonObject & { _id: { $oid: string } };
type StoredBall = Document & Omit<BallEvent, "type" | "timestamp"> & { timestamp: { $date: string } };
type Records = {
  Ball: StoredBall[];
  Commentary: Document[];
  Job: Document[];
};
const collections = ["Ball", "Commentary", "Job"] as const;

async function unpack(row: GameArchive) {
  if (row.version !== 1) throw new Error("Unknown archive version");
  const bytes = await expand(row.payload, { maxOutputLength: maxBytes });
  if (digest(bytes) !== row.digest) throw new Error("Archive checksum mismatch");
  const records: Records = JSON.parse(bytes.toString());
  const balls = records.Ball;
  if (!balls.length || balls.length !== row.lastSeq - row.firstSeq + 1 ||
      balls.some((ball, i) => ball.gameId !== row.gameId || ball.matchId !== row.matchId ||
        ball.seq !== row.firstSeq + i) || balls[0].innings !== 1 || balls.at(-1)?.innings !== 2) {
    throw new Error("Invalid archive range");
  }
  return records;
}

export async function archivedBalls(row: GameArchive): Promise<BallEvent[]> {
  const { Ball } = await unpack(row);
  return Ball.map(ball => {
    // Project the same public fields as Prisma, including absent optional composites.
    const { matchId, gameId, seq, innings, over, attempt, striker, nonStriker, bowler,
      batRuns, extras, wicket, score, timestamp, teamChange } = ball;
    return { type: "ball", matchId, gameId, seq, innings, over, attempt, striker, nonStriker,
      bowler, batRuns, extras, wicket: wicket ?? null, score: { ...score, target: score.target ?? null },
      timestamp: new Date(timestamp.$date).toISOString(), ...(teamChange && { teamChange }) };
  });
}

// Read Mongo Extended JSON so absence, explicit null, ObjectIds and dates survive restore.
async function capture(tx: Prisma.TransactionClient, gameId: string) {
  const Ball = await tx.ball.findRaw({
    filter: { gameId }, options: { sort: { seq: 1 }, limit: 1025 },
  }) as unknown as Records["Ball"];
  if (!Ball.length || Ball.length > 1024) throw new Error("Invalid game size");
  const ids = Ball.map(ball => ball._id);
  const Commentary = await tx.commentary.findRaw({
    filter: { ballId: { $in: ids } }, options: { sort: { _id: 1 }, limit: 1025 },
  }) as unknown as Document[];
  const Job = await tx.job.findRaw({
    filter: { sourceId: { $in: ids.map(id => id.$oid) } }, options: { sort: { _id: 1 }, limit: 4097 },
  }) as unknown as Document[];
  if (Job.length > 4096 || Commentary.length > Ball.length) throw new Error("Too many dependent records");
  return { Ball, Commentary, Job };
}

export function archiveGame(db: PrismaClient, gameId: string, apply = false) {
  return db.$transaction(async tx => {
    const matchId = "demo";
    const match = await tx.match.findUniqueOrThrow({ where: { id: matchId } });
    const game = await tx.game.findUnique({ where: { id: gameId } });
    if (!game?.endedAt || !game.result || game.innings !== 2 || game.matchId !== matchId ||
        match.currentGameId === gameId) return { status: "protected" };
    const recent = await tx.game.findMany({
      where: { matchId, id: { not: match.currentGameId }, endedAt: { not: null } },
      orderBy: [{ startedAt: "desc" }, { id: "desc" }], take: keepGames, select: { id: true },
    });
    if (recent.length < keepGames || recent.some(g => g.id === gameId)) return { status: "protected" };
    const existing = await tx.gameArchive.findUnique({ where: { gameId } });
    if (existing) {
      await unpack(existing);
      return { status: "exists" };
    }
    const records = await capture(tx, gameId);
    if (records.Job.some(job => !job.completedAt || job.leaseOwner != null || job.leaseUntil != null)) {
      return { status: "pending" };
    }
    const balls = records.Ball;
    const overs = await tx.over.findMany({ where: { gameId }, take: 41 });
    if (overs.length > 40 || overs.some(o => o.state !== "void" && o.state !== "complete") ||
        overs.reduce((n, o) => n + o.attempts, 0) !== balls.length ||
        balls.at(-1)!.seq >= match.seq) throw new Error("Incomplete game");
    const bytes = Buffer.from(JSON.stringify(records));
    if (bytes.length > maxBytes) throw new Error("Archive too large");
    const row = {
      gameId, matchId, version: 1, firstSeq: balls[0].seq, lastSeq: balls.at(-1)!.seq,
      digest: digest(bytes), payload: await compress(bytes),
    };
    const stored = apply ? await tx.gameArchive.create({ data: row }) : row;
    if (!isDeepStrictEqual(await unpack(stored), records)) throw new Error("Archive verification failed");
    if (apply) {
      for (const name of collections) {
        const ids = records[name].map(record => record._id.$oid);
        if (!ids.length) continue;
        const where = { id: { in: ids } };
        const deleted = name === "Ball" ? await tx.ball.deleteMany({ where }) :
          name === "Job" ? await tx.job.deleteMany({ where }) : await tx.commentary.deleteMany({ where });
        if (deleted.count !== ids.length) throw new Error("Archive conflict");
      }
    }
    return { status: apply ? "archived" : "ready", balls: balls.length, jobs: records.Job.length,
      commentary: records.Commentary.length, bytes: bytes.length, compressed: row.payload.length };
  }, { timeout: 20000 });
}

export function restoreGame(db: PrismaClient, gameId: string) {
  return db.$transaction(async tx => {
    const row = await tx.gameArchive.findUniqueOrThrow({ where: { gameId, matchId: "demo" } });
    const records = await unpack(row);
    for (const name of collections) {
      const documents = records[name];
      if (!documents.length) continue;
      const result = await tx.$runCommandRaw({ insert: name, documents, ordered: true });
      if (result.ok !== 1 || result.writeErrors || result.writeConcernError || result.n !== documents.length) {
        throw new Error("Restore conflict");
      }
    }
    if (!isDeepStrictEqual(await capture(tx, gameId), records)) throw new Error("Restore verification failed");
    await tx.gameArchive.delete({ where: { gameId } });
    return { status: "restored" };
  }, { timeout: 20000 });
}
