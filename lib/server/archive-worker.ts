import type { PrismaClient } from "@prisma/client";
import { archiveGame } from "./db/archive";
import { startWorker } from "./job-worker";

// Seek the next raw game. Skip blocked work for this sweep so it cannot starve later games.
export async function archiveNext(db: PrismaClient, after: number) {
  const first = await db.ball.findFirst({
    where: { matchId: "demo", seq: { gt: after } }, orderBy: { seq: "asc" }, select: { gameId: true },
  });
  if (!first) return 0;
  const last = await db.ball.findFirst({
    where: { gameId: first.gameId }, orderBy: [{ innings: "desc" }, { seq: "desc" }], select: { seq: true },
  });
  if (!last) return 0;
  try {
    const report = await archiveGame(db, first.gameId, true);
    if (report.status === "protected") return 0;
    console.log(JSON.stringify({ archive: report }));
  } catch {
    console.error("Game archive deferred");
  }
  return last.seq;
}

export function startArchive(db: PrismaClient) {
  let cursor = 0;
  return startWorker("archive", undefined, async () => {
    cursor = await archiveNext(db, cursor);
    return cursor !== 0;
  }, 300_000, 30_000);
}
