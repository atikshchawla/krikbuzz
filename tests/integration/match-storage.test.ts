import { expect, test } from "bun:test";
import { seedMatch, readMatch } from "../../lib/server/db/match";
import { testDatabase } from "./database";

const db = testDatabase();

test("seeding twice keeps the same opening game, teams and eligible over", async () => {
  await seedMatch(db);
  const first = await readMatch(db, "demo");
  await seedMatch(db);
  expect(await readMatch(db, "demo")).toEqual(first);
  expect(first.snapshot).toEqual({
    matchId: "demo", gameId: first.game.id, seq: 0, innings: 1,
    battingTeam: "Harbour Hawks", bowlingTeam: "Summit Foxes",
    score: { runs: 0, wickets: 0, legalBalls: 0, target: null },
    predictionTarget: { gameId: first.game.id, innings: 1, over: 1 },
  });
  expect(new Set([...first.game.home.players, ...first.game.away.players]).size).toBe(22);
  expect(await db.game.count({ where: { matchId: "demo" } })).toBe(1);
  expect(await db.over.findFirst({ where: { gameId: first.game.id } })).toMatchObject({
    innings: 1, over: 1, state: "open", runs: 0,
  });
});
