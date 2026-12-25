import type { PrismaClient, Summary } from "@prisma/client";
import type { SummaryEvent } from "../contracts";
import { generateText, model } from "./ai";
import { writeSummary } from "./summary-lines";

type Publish = (event: SummaryEvent) => void;

function toEvent(matchId: string, { gameId, innings, highlights }: Summary): SummaryEvent {
  if ((innings !== 1 && innings !== 2) || highlights.length !== 3) throw new Error("Invalid summary");
  return {
    type: "summary", matchId, gameId, innings,
    highlights: [highlights[0].text, highlights[1].text, highlights[2].text],
  };
}

// Keep the chase visible when the next game starts one delivery later.
export async function readSummaries(db: PrismaClient, matchId: string) {
  const match = await db.match.findUnique({ where: { id: matchId }, select: { currentGameId: true } });
  if (!match) return null;
  const gameId = match.currentGameId;
  const previous = await db.game.findFirst({
    where: { matchId, id: { not: gameId }, endedAt: { not: null } },
    orderBy: { startedAt: "desc" }, select: { id: true },
  });
  const rows = await db.summary.findMany({
    where: { gameId: { in: previous ? [gameId, previous.id] : [gameId] } },
    orderBy: { innings: "desc" },
  });
  rows.sort((a, b) => Number(b.gameId === gameId) - Number(a.gameId === gameId));
  return { gameId, previousGameId: previous?.id, summaries: rows.map(row => toEvent(matchId, row)) };
}

export async function runSummary(db: PrismaClient, publish: Publish, generate = generateText, clock = Date.now) {
  const owner = crypto.randomUUID();
  const now = clock();
  const due = { $date: new Date(now).toISOString() };
  // Mongo's null also matches lease fields omitted by the delivery writer.
  const claim = await db.$runCommandRaw({
    findAndModify: "Job",
    query: {
      kind: "summary", completedAt: null, retryAt: { $lte: due },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: due } }],
    },
    sort: { retryAt: -1, _id: -1 },
    update: { $set: { leaseOwner: owner, leaseUntil: { $date: new Date(now + 30_000).toISOString() } } },
    fields: { sourceId: 1, attempts: 1 },
  });
  if (claim.ok !== 1 || claim.writeConcernError) throw new Error("Summary claim failed");
  if (!claim.value) return;
  const { sourceId, attempts } = claim.value as { sourceId: string; attempts: number };
  const { matchId, gameId, innings, seq } = await db.ball.findUniqueOrThrow({ where: { id: sourceId } });
  const balls = await db.ball.findMany({
    where: { gameId, innings, seq: { lte: seq } }, orderBy: { seq: "asc" },
    select: { seq: true, over: true, score: true, wicket: true },
  });
  const highlights = await writeSummary(balls, generate).catch(() => null);
  const event = await db.$transaction(async tx => {
    const finished = new Date(clock());
    const delay = attempts >= 3 ? 3_600_000 : 60_000 * 2 ** attempts;
    const updated = await tx.job.updateMany({
      where: { kind: "summary", sourceId, leaseOwner: owner, leaseUntil: { gt: finished } },
      data: {
        leaseOwner: null, leaseUntil: null, attempts: { increment: 1 },
        ...(highlights ? { completedAt: finished } : { retryAt: new Date(+finished + delay) }),
      },
    });
    if (!updated.count || !highlights) return;
    return toEvent(matchId, await tx.summary.create({ data: { gameId, innings, highlights, model } }));
  });
  if (event) publish(event);
}

export function startSummaries(db: PrismaClient, publish: Publish) {
  let pending: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (pending) return;
    pending = runSummary(db, publish).catch(() => console.error("Summary deferred"))
      .finally(() => { pending = undefined; });
  }, 3000).unref();
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
