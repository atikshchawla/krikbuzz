import { expect, test } from "bun:test";
import { readMatchFeed } from "@/lib/server/db/match-feed";
import { opening, reduceBall, type Outcome } from "@/lib/t20";
import { readBalls, readMatch, seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { testDatabase } from "./database";

const db = testDatabase();

test("a fenced restart resumes the attempt, free hit and strike, then loops without losing a sequence", async () => {
  const id = "simulator";
  await seedMatch(db, id);
  const { game } = await readMatch(db, id);
  const first = await deliver(db, id, "one", { noBalls: 1, batRuns: 1 });
  expect(first).toMatchObject({ seq: 1, striker: "Ari Shah", score: { runs: 2, legalBalls: 0 } });
  expect(await deliver(db, id, "two", {})).toBeNull();
  await db.$disconnect();
  await db.match.update({ where: { id }, data: { leaseUntil: new Date(0) } });
  await seedMatch(db, id);
  const resumed = await deliver(db, id, "two", { dismissal: "caught" });
  expect(resumed).toMatchObject({ seq: 2, attempt: 2, striker: "Dev Rai", wicket: null });
  expect(await deliver(db, id, "one", {})).toBeNull();

  const remaining: Outcome[] = [...Array(10).fill({ dismissal: "bowled" }), { batRuns: 4 }, {}];
  for (const outcome of remaining) {
    const event = await deliver(db, id, "two", outcome);
    const { snapshot } = await readMatch(db, id);
    expect(event).toMatchObject({ seq: snapshot.seq, score: snapshot.score, gameId: snapshot.gameId });
    if (snapshot.seq === 12) {
      expect(snapshot.predictionTarget).toEqual({ gameId: game.id, innings: 2, over: 1 });
    }
    if (snapshot.seq === 13) {
      expect(snapshot.predictionTarget).toMatchObject({ innings: 1, over: 1 });
      expect(snapshot.predictionTarget!.gameId).not.toBe(game.id);
    }
  }

  const history = await readBalls(db, id, 0, 14);
  expect(history[12]).toMatchObject({ innings: 2, score: { runs: 4, target: 3 } });
  expect(history[13]).toMatchObject({ innings: 1, seq: 14, attempt: 1, score: { runs: 0, target: null } });
  let position = opening;
  for (const event of history) {
    const { ball, next } = reduceBall(game, position, {
      batRuns: event.batRuns, ...event.extras, dismissal: event.wicket?.kind,
    });
    expect(event).toMatchObject(ball);
    position = next;
  }
}, 15_000);

test("the final over advertises one stable opening over across each transition", async () => {
  const id = "full-game";
  await seedMatch(db, id);
  const { game } = await readMatch(db, id);
  let nextId = "";
  for (let seq = 1; seq <= 241; seq++) {
    const event = await deliver(db, id, "loop", {});
    expect(event?.seq).toBe(seq);
    const { snapshot, game: current } = await readMatch(db, id);
    expect(snapshot.score).toEqual(event!.score);
    if (seq >= 115 && seq <= 120) {
      expect(snapshot.predictionTarget).toEqual({ gameId: game.id, innings: 2, over: 1 });
    }
    if (seq === 235) {
      nextId = snapshot.predictionTarget!.gameId;
      expect(nextId).not.toBe(game.id);
    }
    if (seq >= 235 && seq <= 240) {
      expect(snapshot.predictionTarget).toEqual({ gameId: nextId, innings: 1, over: 1 });
    }
    if (seq === 240) {
      expect(current.result).toBe("Tie");
      const feed = await readMatchFeed(db, id);
      expect(feed.balls).toHaveLength(36);
      expect(feed.lineups[1]).toEqual(game.home.players);
      expect(feed.lineups[2]).toEqual(game.away.players);
      for (const innings of [1, 2] as const) {
        const card = feed.scorecard[innings]!;
        expect(card.score.legalBalls).toBe(120);
        expect(card.batters.map((row) => row.balls)).toEqual([60, 60]);
        expect(card.bowlers.map((row) => row.maidens)).toEqual([4, 4, 4, 4, 4]);
      }
    }
    if (seq === 241) {
      expect(snapshot.gameId).toBe(nextId);
      const feed = await readMatchFeed(db, id);
      expect(feed.scorecard[1]?.score.legalBalls).toBe(1);
      expect(feed.scorecard[2]).toBeUndefined();
    }
  }
}, 90_000);
