import { expect, test } from "bun:test";
import type { BallEvent } from "@/lib/contracts";
import { filterDeliveries, selectOver } from "@/lib/commentary-filters";

const four: BallEvent = {
  type: "ball", matchId: "demo", gameId: "one", seq: 14, innings: 1,
  over: 3, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej",
  timestamp: "2026-01-01T00:00:00Z", batRuns: 4, wicket: null,
  extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
  score: { runs: 20, wickets: 1, legalBalls: 13, target: null },
};

test("highlights combine wickets and bat boundaries, excluding four extras", () => {
  const byes = { ...four, seq: 13, batRuns: 0, extras: { ...four.extras, byes: 4 } };
  const wicket = { ...four, seq: 12, batRuns: 0, wicket: { player: "Ari", kind: "caught" } };
  const six = { ...four, seq: 11, batRuns: 6, extras: { ...four.extras, noBalls: 1 } };
  const balls = [four, byes, wicket, six];
  expect(filterDeliveries(balls, "All")).toEqual(balls);
  expect(filterDeliveries(balls, "Highlights")).toEqual([four, wicket, six]);
  expect(filterDeliveries(balls, "Wickets")).toEqual([wicket]);
  expect(filterDeliveries(balls, "Boundaries")).toEqual([four, six]);
});

test("a selected over retains rolled-off attempts without duplicating live balls or jumping ahead", () => {
  const first = { ...four, seq: 13 };
  const second = { ...four, attempt: 2 };
  const third = { ...four, attempt: 3, seq: 15 };
  const future = { ...four, attempt: 4, seq: 16 };
  const recent = [third, second];
  expect(selectOver(recent, 3, [future, second, first])).toEqual([third, second, first]);
});

test("older history stays within the current match, game, innings and chosen over", () => {
  const latest = { ...four, over: 10, seq: 60 };
  expect(selectOver([latest], 3, [
    { ...four, matchId: "other" }, { ...four, gameId: "previous" },
    { ...four, innings: 2 }, { ...four, over: 2 }, four,
  ])).toEqual([four]);
});
