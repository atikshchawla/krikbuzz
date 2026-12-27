import { renderToStaticMarkup } from "react-dom/server";
import { Scorecard } from "@/app/scorecard";
import { expect, test } from "bun:test";
import type { BallEvent } from "@/lib/contracts";
import { advanceFeed, initialFeed } from "@/lib/live-feed";
import { opening, reduceBall, type Outcome } from "@/lib/t20";

const home = { name: "Harbour Hawks", players: Array.from({ length: 11 }, (_, i) => "Ari " + i) };
const away = { name: "Summit Foxes", players: Array.from({ length: 11 }, (_, i) => "Rai " + i) };

function play(outcomes: Outcome[]) {
  let position = opening;
  return outcomes.map((outcome, index): BallEvent => {
    const { ball, next } = reduceBall({ home, away }, position, outcome);
    position = next;
    return { ...ball, type: "ball", matchId: "demo", gameId: "one", seq: index + 1,
      timestamp: "2026-01-01T00:00:00Z" };
  });
}

function replay(history: BallEvent[]) {
  return initialFeed({ ...history.at(-1)!, battingTeam: home.name, bowlingTeam: away.name,
    predictionTarget: null }, history);
}

test("over scores survive feed trimming and include illegal deliveries in the correct over", () => {
  const history = play([
    { wides: 2 }, { noBalls: 1, batRuns: 4 }, { byes: 2 }, { legByes: 1 },
    {}, {}, {}, { dismissal: "caught" }, { wides: 1 }, ...Array(114).fill({}),
  ]);
  const first = replay(history.slice(0, 8));
  const partial = advanceFeed(first, history[8])!;
  expect(first.scorecard[1]?.overs).toEqual([{ runs: 10, wickets: 1, legalBalls: 6, target: null }]);
  expect(partial.scorecard[1]?.overs[1]).toMatchObject({ runs: 11, legalBalls: 6 });
  const full = replay(history);
  expect(full.balls).toHaveLength(36);
  expect(full.scorecard[1]?.overs).toHaveLength(20);
  expect(full.scorecard[1]?.overs[0]).toEqual(first.score);
  expect(full.scorecard[1]?.overs[19]).toEqual(full.score);
});

test("a winning wide updates the chase alone and a new game clears both series", () => {
  const history = play([...Array(120).fill({}), { wides: 1 }]);
  const before = replay(history.slice(0, 120));
  const chase = advanceFeed(before, history[120])!;
  expect(chase.scorecard[1]?.overs).toEqual(before.scorecard[1]?.overs);
  expect(chase.scorecard[2]?.overs).toEqual([{ runs: 1, wickets: 0, legalBalls: 0, target: 1 }]);
  const next = advanceFeed(chase, { ...history[0], gameId: "two", seq: 122 })!;
  expect(next.scorecard[2]).toBeUndefined();
  expect(next.scorecard[1]?.overs).toEqual([history[0].score]);
});

test("the comparison labels the partial chase and exposes both scores and rates", () => {
  const history = play([...Array(120).fill({ batRuns: 1 }), { batRuns: 4 }]);
  const chase = advanceFeed(replay(history.slice(0, 120)), history[120])!;
  const html = renderToStaticMarkup(<Scorecard feed={chase} />);
  const panel = html.split("</details>")[0].split("<details")[1] ?? "";
  for (const value of ["Over by over", home.name, away.name, "6/0", "4/0", "1.0", "0.1", "6.00", "24.00"]) {
    expect(panel).toContain(value);
  }
});

test("the timeline keeps early boundaries and wickets when the archive has no recent balls", () => {
  const history = play([{ wides: 1 }, { noBalls: 1, batRuns: 4 }, {}, { dismissal: "caught" },
    ...Array(118).fill({}), { batRuns: 6 }]);
  const feed = advanceFeed(replay(history.slice(0, -1)), history.at(-1)!)!;
  const html = renderToStaticMarkup(<Scorecard feed={{ ...feed, balls: [] }} />);
  const timeline = html.split("Match timeline")[1]?.split("</details>")[0] ?? "";
  for (const value of ["Four", "Wicket", "Chase begins", "Six", "Target 7",
    "Summit Foxes", "6/0", "Over 1", "Attempt 1", "Ari 6 to Rai 0"]) {
    expect(timeline).toContain(value);
  }
});

test("crossing fifty on a no-ball records one moment with the actual attempt and legal count", () => {
  const feed = replay(play([...Array(8).fill({ batRuns: 6 }), { noBalls: 1, batRuns: 4 }]));
  const html = renderToStaticMarkup(<Scorecard feed={feed} />);
  const timeline = html.split("Match timeline")[1].split("</details>")[0];
  for (const value of ["Team 50", "53/0", "1.2 ov", "Over 2 · Attempt 3", "4 runs · 1 nb", "9 of 9"]) {
    expect(timeline).toContain(value);
  }
});

test("the last ball marks the innings break and a winning wide closes the chase", () => {
  const history = play([...Array(120).fill({}), { wides: 1 }]);
  const chase = advanceFeed(replay(history.slice(0, -1)), history.at(-1)!)!;
  const timeline = renderToStaticMarkup(<Scorecard feed={chase} />).split("Match timeline")[1].split("</details>")[0];
  for (const value of ["Innings break", "Target reached", "1 wd", "0.0 ov", "3 of 3"]) {
    expect(timeline).toContain(value);
  }
});
