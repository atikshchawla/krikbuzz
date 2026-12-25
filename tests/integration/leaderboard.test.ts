import { expect, test } from "bun:test";
import { seedMatch } from "@/lib/server/db/match";
import type { LiveEvent } from "@/lib/contracts";
import { leaderboardPublisher, readLeaderboard } from "@/lib/server/leaderboard";
import { readPredictions } from "@/lib/server/predictions";
import { testDatabase } from "./database";

const db = testDatabase();

test("equal scores share rank in user ID order, including fans who scored zero", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  const { currentGameId: gameId } = await db.match.findUniqueOrThrow({ where: { id: matchId } });
  const ids = await Promise.all(["Ari", "Dev", "Sam"].map(async (name) => {
    const { id } = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name } });
    return id;
  }));
  const [a, b, c] = ids;
  await db.standing.createMany({ data: [
    { gameId, userId: a, points: 0 },
    { gameId, userId: c, points: 13 },
    { gameId, userId: b, points: 13 },
    { gameId: crypto.randomUUID(), userId: a, points: 20 },
  ] });
  const dev = { userId: b, name: "Dev", points: 13, rank: 1 };
  const sam = { userId: c, name: "Sam", points: 13, rank: 1 };
  expect(await readPredictions(db, matchId, a)).toMatchObject({ standing: { points: 0, rank: 3 } });
  expect(await readPredictions(db, matchId, c)).toMatchObject({ standing: { points: 13, rank: 1 } });
  expect(await readPredictions(db, matchId)).toMatchObject({ standing: null });
  expect(await readLeaderboard(db, matchId)).toEqual({
    gameId,
    standings: [...(b < c ? [dev, sam] : [sam, dev]), { userId: a, name: "Ari", points: 0, rank: 3 }],
  });
});

test("a settlement publishes the public board and ignores late work from a previous game", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  const { currentGameId: gameId } = await db.match.findUniqueOrThrow({ where: { id: matchId } });
  const fan = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Rai" } });
  await db.standing.create({ data: { gameId, userId: fan.id, points: 3 } });

  const events: LiveEvent[] = [];
  const publisher = leaderboardPublisher(db, (event) => events.push(event));
  publisher.onSettled(gameId);
  await publisher.drain();
  await db.match.update({ where: { id: matchId }, data: { currentGameId: crypto.randomUUID() } });
  publisher.onSettled(gameId);
  await publisher.drain();
  expect(events).toEqual([{
    type: "leaderboard", matchId, gameId,
    standings: [{ userId: fan.id, name: "Rai", rank: 1, points: 3 }],
  }]);
});
