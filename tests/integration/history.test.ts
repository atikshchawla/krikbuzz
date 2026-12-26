import { expect, test } from "bun:test";
import { deliver } from "@/lib/server/simulator";
import { readArchivedGame, readHistory } from "@/lib/server/db/history";
import { readMatch, seedMatch } from "@/lib/server/db/match";
import { testDatabase } from "./database";

const db = testDatabase();

test("history pages keep equal start times stable and omit unfinished and unrelated games", async () => {
  const matchId = "archive";
  await seedMatch(db, matchId);
  const { game } = await readMatch(db, matchId);
  const completed = { ...game, state: {}, result: "Tie", endedAt: new Date(), innings: 2 };
  const ids = Array.from({ length: 11 }, () => crypto.randomUUID()).sort().reverse();
  await db.game.createMany({ data: [
    ...ids.map(id => ({ ...completed, id })),
    { ...completed, id: crypto.randomUUID(), matchId: "other" },
    { ...game, state: {}, id: crypto.randomUUID() },
  ] });
  const first = await readHistory(db, matchId);
  expect(first.games.map(row => row.id)).toEqual(ids.slice(0, 10));
  expect(first.games[0]).not.toHaveProperty("state");
  const second = await readHistory(db, matchId, first.next);
  expect(second.games.map(row => row.id)).toEqual(ids.slice(10));
  expect(second.next).toBeUndefined();
});

test("only after rollover can guests read both innings and over totals", async () => {
  const matchId = "history-rollover";
  await seedMatch(db, matchId);
  const { game } = await readMatch(db, matchId);
  for (let i = 0; i < 10; i++) await deliver(db, matchId, "writer", { dismissal: "bowled" });
  await deliver(db, matchId, "writer", { batRuns: 4 });
  expect((await readHistory(db, matchId)).games).toEqual([]);
  expect(await readArchivedGame(db, matchId, game.id)).toBeNull();
  await deliver(db, matchId, "writer", {});
  await seedMatch(db, "unrelated");
  expect(await readArchivedGame(db, "unrelated", game.id)).toBeNull();
  expect(await readArchivedGame(db, matchId, crypto.randomUUID())).toBeNull();
  const archive = await readArchivedGame(db, matchId, game.id);
  expect(archive?.feed.scorecard[1]?.score.wickets).toBe(10);
  expect(archive?.feed.scorecard[2]?.overs[0].runs).toBe(4);
  expect(archive?.feed.lineups[1]).toEqual(game.home.players);
  expect(archive).not.toHaveProperty("state");
  expect(archive?.feed).not.toHaveProperty("predictionTarget");
});
