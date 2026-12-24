import type { PrismaClient } from "@prisma/client";
import type { LeaderboardResponse } from "../contracts";

export function readLeaderboard(db: PrismaClient, matchId: string): Promise<LeaderboardResponse | null> {
  return db.$transaction(async (tx) => {
    const match = await tx.match.findUnique({
      where: { id: matchId }, select: { currentGameId: true },
    });
    if (!match) return null;
    const gameId = match.currentGameId;
    const rows = await tx.standing.findMany({
      where: { gameId },
      orderBy: [{ points: "desc" }, { userId: "asc" }],
      select: { userId: true, points: true },
    });
    const users = await tx.user.findMany({
      where: { id: { in: rows.map((row) => row.userId) } },
      select: { id: true, name: true },
    });
    const names = new Map(users.map(({ id, name }) => [id, name]));
    let rank = 0;
    const standings = rows.map(({ userId, points }, index) => {
      if (points !== rows[index - 1]?.points) rank = index + 1;
      return { userId, name: names.get(userId) ?? "Former fan", points, rank };
    });
    return { gameId, standings };
  });
}
