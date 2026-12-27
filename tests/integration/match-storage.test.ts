import { advanceFeed } from "@/lib/live-feed";
import { saveScorecard } from "@/lib/offline";
import { readArchivedGame, readHistory } from "@/lib/server/db/history";
import { readMatchFeed } from "@/lib/server/db/match-feed";
import { deliver } from "@/lib/server/simulator";
import { expect, test } from "bun:test";
import { seedMatch, readMatch, readBalls } from "../../lib/server/db/match";
import { testDatabase } from "./database";

const db = testDatabase();

test("seeding twice keeps the same opening game, teams and eligible over", async () => {
  await seedMatch(db, "seed");
  const first = await readMatch(db, "seed");
  await seedMatch(db, "seed");
  expect(await readMatch(db, "seed")).toEqual(first);
  expect(first.snapshot).toEqual({
    matchId: "seed", gameId: first.game.id, seq: 0, innings: 1,
    battingTeam: "Mumbai", bowlingTeam: "Chennai",
    score: { runs: 0, wickets: 0, legalBalls: 0, target: null },
    predictionTarget: { gameId: first.game.id, innings: 1, over: 1 },
  });
  expect(new Set([...first.game.home.players, ...first.game.away.players]).size).toBe(22);
  expect(await db.game.count({ where: { matchId: "seed" } })).toBe(1);
  expect(await db.over.findFirst({ where: { gameId: first.game.id } })).toMatchObject({
    innings: 1, over: 1, state: "open", runs: 0,
  });
});

test("the legacy demo switches only on rollover, including replay and the offline copy", async () => {
  await seedMatch(db);
  const { game } = await readMatch(db, "demo");
  const home = { ...game.home, name: "Harbour Hawks" };
  const away = { ...game.away, name: "Summit Foxes" };
  await db.game.update({ where: { id: game.id }, data: { home, away } });
  const play = (outcome = {}) => deliver(db, "demo", "writer", outcome);
  for (let i = 0; i < 10; i++) await play({ dismissal: "bowled" });
  await seedMatch(db);
  await play({ batRuns: 4 });
  const final = await readMatchFeed(db, "demo");
  expect(final).toMatchObject({ seq: 11, battingTeam: away.name, bowlingTeam: home.name });

  const first = (await play({ wides: 1 }))!;
  const current = await readMatchFeed(db, "demo");
  expect(current).toMatchObject({ seq: 12, battingTeam: "Mumbai", bowlingTeam: "Chennai", lineups: final.lineups });
  expect(current.gameId).not.toBe(game.id);
  expect(advanceFeed(final, first)).toEqual(current);
  const [replayed] = await readBalls(db, "demo", 11, 12);
  expect(advanceFeed(final, replayed)).toEqual(current);
  let saved = "";
  const storage = { getItem: () => saved, setItem: (_: string, value: string) => { saved = value; } };
  for (const feed of [final, current, final]) saveScorecard(feed, Date.now(), storage);
  expect(JSON.parse(saved)).toMatchObject({ seq: 12, batting: "Mumbai", bowling: "Chennai" });
  expect(saved).not.toContain("Hawks");
  expect((await readHistory(db, "demo")).games).toMatchObject([{
    id: game.id, home: { name: home.name }, away: { name: away.name }, result: "Summit Foxes won",
  }]);
  expect((await readArchivedGame(db, "demo", game.id))?.feed).toMatchObject({
    battingTeam: away.name, bowlingTeam: home.name, lineups: final.lineups, seq: 11,
  });
  for (let i = 0; i < 10; i++) await play({ dismissal: "bowled" });
  await play({ batRuns: 4 });
  expect((await readMatch(db, "demo")).game.result).toBe("Chennai won");
  const before = await readMatchFeed(db, "demo");
  const changed = (await play())!;
  const updated = await readMatchFeed(db, "demo");
  expect(advanceFeed(before, changed)).toEqual(updated);
  expect(updated.lineups[1][0]).toBe("Arjun Bhat");
  expect((await readMatch(db, "demo")).snapshot).toMatchObject({
    seq: 24, battingTeam: "Bengaluru", bowlingTeam: "Kolkata",
  });
});

test("custom teams carry over with their players and no rename event", async () => {
  const id = "club";
  await seedMatch(db, id);
  const { game } = await readMatch(db, id);
  const home = { ...game.home, name: "Harbour Hawks" };
  const away = { ...game.away, name: "Visitors" };
  await db.game.update({ where: { id: game.id }, data: { home, away } });
  for (let i = 0; i < 10; i++) await deliver(db, id, "writer", { dismissal: "bowled" });
  await deliver(db, id, "writer", { batRuns: 1 });
  const first = await deliver(db, id, "writer", {});
  expect(first).not.toHaveProperty("teamChange");
  expect((await readMatch(db, id)).game).toMatchObject({ home, away });
});
