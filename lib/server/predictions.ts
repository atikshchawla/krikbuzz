import { Prisma, type PrismaClient } from "@prisma/client";
import type { OverPredictionRequest } from "../contracts";
import { update, writeTransaction } from "./db/transaction";

async function matchTarget(tx: Prisma.TransactionClient, id: string) {
  const match = await tx.match.findUnique({ where: { id } });
  if (!match) return null;
  return tx.game.findUniqueOrThrow({
    where: { id: match.currentGameId, matchId: id },
    select: { id: true, predictionTarget: true },
  });
}

export function readPredictions(db: PrismaClient, id: string, userId?: string) {
  return db.$transaction(async (tx) => {
    const game = await matchTarget(tx, id);
    if (!game) return null;
    const advertised = game.predictionTarget;
    const open = advertised && await tx.over.findUnique({
      where: { gameId_innings_over: advertised, state: "open", attempts: 0 },
    });
    const target = open ? advertised : null;
    const saved = userId && target ? await tx.prediction.findUnique({
      where: { gameId_innings_over_userId: { ...target, userId } },
    }) : null;
    const previous = userId ? await tx.prediction.findMany({
      where: { userId, gameId: game.id, ...(saved && { NOT: { id: saved.id } }) },
      orderBy: [{ innings: "desc" }, { over: "desc" }],
      select: { gameId: true, innings: true, over: true, bucket: true, points: true },
      take: 3,
    }) : [];
    const overs = previous.length ? await tx.over.findMany({
      where: { OR: previous.map(({ gameId, innings, over }) => ({ gameId, innings, over })) },
    }) : [];
    const recent = previous.map((pick) => {
      const result = overs.find((row) => row.gameId === pick.gameId &&
        row.innings === pick.innings && row.over === pick.over);
      if (!result) throw new Error("Missing prediction over");
      return { ...pick, state: result.state, runs: result.runs };
    });
    return { target, bucket: saved?.bucket ?? null, recent };
  });
}

export async function submitPrediction(
  db: PrismaClient, id: string, userId: string, pick: OverPredictionRequest & { gameId?: string },
) {
  let gameId = pick.gameId;
  try {
    return await writeTransaction(db, async (tx) => {
      const game = await matchTarget(tx, id);
      if (!game) return "missing";
      const target = game.predictionTarget;
      if (!target || target.innings !== pick.innings || target.over !== pick.over) return "locked";
      gameId ??= target.gameId;
      if (gameId !== target.gameId) return "locked";

      // A real write conflicts with both first-attempt locking and early innings voiding.
      // The counter and the pick roll back together on duplicate or conflict.
      const matched = await update(tx, "Over", [{
        q: { ...target, state: "open", attempts: 0 },
        u: { $inc: { submissions: 1 } },
      }]);
      if (!matched) return "locked";

      await tx.prediction.createMany({ data: [{ ...target, userId, bucket: pick.bucket }] });
      return "accepted";
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return "duplicate";
    }
    throw error;
  }
}
