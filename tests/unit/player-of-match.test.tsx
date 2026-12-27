import { renderToStaticMarkup } from "react-dom/server";
import { Scorecard } from "@/app/scorecard";
import { expect, test } from "bun:test";
import { initialFeed } from "@/lib/live-feed";
import { playerOfMatch } from "@/lib/player-of-match";
import { opening, reduceBall, type Outcome } from "@/lib/t20";

const runOut = { dismissal: "run out" };
const tenOut = Array<Outcome>(10).fill(runOut);

function game(...outcomes: Outcome[]) {
  const home = { name: "Hawks", players: Array.from({ length: 11 }, (_, i) => "Hawk " + i) };
  const away = { name: "Foxes", players: Array.from({ length: 11 }, (_, i) => "Fox " + i) };
  home.players[0] = away.players[6] = "Ari";
  let position = opening;
  const balls = outcomes.map((outcome, i) => {
    const { ball, next } = reduceBall({ home, away }, position, outcome);
    position = next;
    return { ...ball, type: "ball" as const, matchId: "demo", gameId: "one", seq: i + 1, timestamp: "" };
  });
  const last = balls[balls.length - 1];
  return initialFeed({
    ...last, predictionTarget: null,
    battingTeam: last.innings === 2 ? away.name : home.name,
    bowlingTeam: last.innings === 2 ? home.name : away.name,
  }, balls);
}

test("combines a bowler's wicket and batting runs without crediting extras or run-outs", () => {
  const feed = game({ batRuns: 4 }, { dismissal: "caught" }, ...tenOut.slice(1),
    ...tenOut.slice(0, 5), { noBalls: 1, batRuns: 4 });
  expect(playerOfMatch(feed)).toEqual([
    { name: "Ari", team: "Foxes", runs: 4, wickets: 1, points: 24 },
  ]);
});

test("withholds the award during a chase and when only extras and run-outs decide the result", () => {
  expect(playerOfMatch(game({ batRuns: 6 }, ...tenOut, { batRuns: 4 }))).toEqual([]);
  expect(playerOfMatch(game(...tenOut, { wides: 1 }))).toEqual([]);
});

test("shares first place across teams even for namesakes at the end of 20 overs", () => {
  const feed = game({ batRuns: 6 }, { batRuns: 6 }, { batRuns: 6 }, { batRuns: 2 },
    { dismissal: "bowled" }, ...tenOut.slice(1), ...Array<Outcome>(120).fill({}));
  expect(playerOfMatch(feed)).toEqual([
    { name: "Ari", team: "Hawks", runs: 20, wickets: 0, points: 20 },
    { name: "Ari", team: "Foxes", runs: 0, wickets: 1, points: 20 },
  ]);
});

test("the scorecard explains a shared award only after the final wicket", () => {
  const outcomes = [{ batRuns: 4 }, ...tenOut, { batRuns: 4 }, ...tenOut.slice(1)];
  expect(renderToStaticMarkup(<Scorecard feed={game(...outcomes)} />)).not.toContain("Player of the Match");
  const html = renderToStaticMarkup(<Scorecard feed={game(...outcomes, runOut)} />);
  expect(html).toContain("Player of the Match");
  expect(html).toContain("Shared");
  expect(html.match(/4 points/g)).toHaveLength(2);
  expect(html).toContain("20 points per wicket");
  expect(html).toContain("fielding");
});
