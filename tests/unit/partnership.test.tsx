import { renderToStaticMarkup } from "react-dom/server";
import { Scorecard } from "@/app/scorecard";
import { expect, test } from "bun:test";
import type { BallEvent } from "@/lib/contracts";
import { advanceFeed, feedSize, initialFeed } from "@/lib/live-feed";
import { opening, reduceBall, type Outcome } from "@/lib/t20";

const teams = {
  home: { name: "Hawks", players: Array.from({ length: 11 }, (_, i) => "H" + i) },
  away: { name: "Foxes", players: Array.from({ length: 11 }, (_, i) => "F" + i) },
};
const start = initialFeed({
  matchId: "demo", gameId: "one", seq: 0, innings: 1, score: opening.score,
  battingTeam: teams.home.name, bowlingTeam: teams.away.name, predictionTarget: null,
}, []);

function play(outcomes: Outcome[]) {
  let position = opening;
  let feed = start;
  const history: BallEvent[] = [];
  for (const outcome of outcomes) {
    const { ball, next } = reduceBall(teams, position, outcome);
    const event: BallEvent = {
      ...ball, matchId: "demo", gameId: "one", seq: history.length + 1,
      timestamp: "2026-01-01T00:00:00Z", type: "ball",
    };
    history.push(event);
    feed = advanceFeed(feed, event)!;
    position = next;
  }
  return { feed, history };
}

test("wickets survive feed trimming and replay, separate the chase and reset with the game", () => {
  const { feed, history } = play([
    { byes: 2 }, { legByes: 2 }, { wides: 2, dismissal: "run out" },
    { noBalls: 1, batRuns: 2, dismissal: "run out" },
    ...Array(118).fill({}), { dismissal: "bowled" },
  ]);
  expect(feed.scorecard[1]?.fallOfWickets).toEqual([
    { player: "H0", runs: 6, wickets: 1, legalBalls: 2 },
    { player: "H1", runs: 9, wickets: 2, legalBalls: 2 },
  ]);
  expect(feed.scorecard[2]?.fallOfWickets).toEqual([
    { player: "F0", runs: 0, wickets: 1, legalBalls: 1 },
  ]);
  const replay = initialFeed({ ...feed, predictionTarget: null }, history);
  expect(replay.scorecard).toEqual(feed.scorecard);
  const html = renderToStaticMarkup(<Scorecard feed={replay} />);
  expect(html.match(/>Fall of wickets</g)).toHaveLength(2);
  const first = html.split('aria-label="Hawks fall of wickets"')[1]?.split("</ol>")[0];
  expect(first).toMatch(/6\/1.*H0.*0\.2 ov.*9\/2.*H1.*0\.2 ov/);
  const next = advanceFeed(feed, { ...history[0], seq: feed.seq + 1, gameId: "two" })!;
  expect(next.scorecard[1]?.fallOfWickets).toEqual([]);
  expect(next.scorecard[2]).toBeUndefined();
});

test("strike changes preserve contributions and only legal deliveries count for the pair", () => {
  const { feed } = play([
    { batRuns: 1 }, { wides: 1 }, { noBalls: 1, batRuns: 4 }, { byes: 1 }, { legByes: 2 },
  ]);
  expect(feed.scorecard[1]?.partnership).toEqual({
    runs: 10, legalBalls: 3, extras: 5, endedByWicket: false,
    pair: [{ name: "H0", runs: 1, balls: 2 }, { name: "H1", runs: 4, balls: 2 }],
  });
});

test("a run out includes the delivery, then both batters start from zero", () => {
  const { feed, history } = play([{ batRuns: 4 }, { wides: 2, dismissal: "run out" }, { batRuns: 2 }]);
  const before = advanceFeed(start, history[0])!;
  const out = advanceFeed(before, history[1])!;
  expect(before.scorecard[1]?.partnership?.runs).toBe(4);
  expect(out.scorecard[1]?.partnership).toMatchObject({
    runs: 6, extras: 2, legalBalls: 1, endedByWicket: true,
  });
  expect(feed.scorecard[1]?.partnership).toEqual({
    runs: 2, extras: 0, legalBalls: 1, endedByWicket: false,
    pair: [{ name: "H1", runs: 2, balls: 1 }, { name: "H2", runs: 0, balls: 0 }],
  });
});

test("full replay retains opening runs across overs, then separates the chase and next game", () => {
  const { feed, history } = play([{ batRuns: 4 }, ...Array(119).fill({}), { batRuns: 6 }]);
  expect(feed.scorecard[1]?.partnership).toMatchObject({ runs: 4, legalBalls: 120 });
  expect(feed.scorecard[2]?.partnership).toMatchObject({ runs: 6, legalBalls: 1 });
  const first = initialFeed({
    ...start, score: history[119].score, seq: 120, predictionTarget: null,
  }, history);
  expect(first.balls).toHaveLength(feedSize);
  expect(first.scorecard[1]?.partnership).toEqual(feed.scorecard[1]?.partnership);
  const next = advanceFeed(feed, { ...history[0], seq: feed.seq + 1, gameId: "two" })!;
  expect(next.scorecard[2]).toBeUndefined();
  expect(next.scorecard[1]?.partnership).toMatchObject({ runs: 4, legalBalls: 1 });
});

test("the scorecard distinguishes active, broken and final stands without guessing the next pair", () => {
  const render = (outcomes: Outcome[]) => renderToStaticMarkup(<Scorecard feed={play(outcomes).feed} />);
  expect(render([])).not.toContain("partnership");
  const live = render([{ batRuns: 4, noBalls: 1 }]);
  for (const text of ["Current partnership", "5 runs", "0 legal balls", "4 (1)", "0 (0)", "Extras 1"]) {
    expect(live).toContain(text);
  }
  const broken = render([{ dismissal: "bowled" }]);
  expect(broken).toContain("Last partnership");
  expect(broken).toContain("1 legal ball");
  expect(broken).not.toContain("Current partnership");
  expect(render(Array(120).fill({}))).toContain("Final partnership");
  const finished = render([...Array(10).fill({ dismissal: "bowled" }), { wides: 1 }]);
  expect(finished.match(/Final partnership/g)).toHaveLength(2);
  expect(finished).not.toContain("Current partnership");
});
