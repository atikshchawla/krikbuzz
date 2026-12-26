import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Scoreboard } from "@/app/scoreboard";
import { initialFeed } from "@/lib/live-feed";

const feed = initialFeed({
  matchId: "demo", gameId: "one", seq: 120, innings: 2,
  battingTeam: "Summit Foxes", bowlingTeam: "Harbour Hawks", predictionTarget: null,
  score: { runs: 151, wickets: 5, legalBalls: 119, target: 155 },
}, []);

test("the scoreboard pairs the chase with both teams and connection status", () => {
  const html = renderToStaticMarkup(<Scoreboard feed={feed} status="Offline" />);
  for (const text of ["Summit Foxes", "Harbour Hawks", "4 needed from 1 ball", "Offline", "Target", "155"]) {
    expect(html).toContain(text);
  }
  expect(html).toContain('role="status"');
});

test("completed chases replace the equation with the result", () => {
  for (const [runs, result] of [[153, "Harbour Hawks won"], [154, "Match tied"], [155, "Summit Foxes won"]] as const) {
    const final = { ...feed, score: { ...feed.score, legalBalls: 120, runs } };
    const html = renderToStaticMarkup(<Scoreboard feed={final} status="Live" />);
    expect(html).toContain(result);
    expect(html).not.toContain("needed");
  }
});

test("a chase shows the recorded first innings without inventing missing figures", () => {
  const card = {
    score: { runs: 154, wickets: 7, legalBalls: 120, target: null },
    overConceded: 0, batters: [], bowlers: [],
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  };
  const chase = { ...feed, scorecard: { 1: card } };
  expect(renderToStaticMarkup(<Scoreboard feed={chase} status="Live" />)).toContain("154/7");
  expect(renderToStaticMarkup(<Scoreboard feed={feed} status="Live" />)).not.toContain("154/");
});

test("a first innings shows balls left and no target", () => {
  const first = { ...feed, innings: 1 as const, score: { ...feed.score, target: null } };
  const html = renderToStaticMarkup(<Scoreboard feed={first} status="Reconnecting" />);
  expect(html).toContain("1 ball left");
  expect(html).toContain("Reconnecting");
  expect(html).not.toContain("Target");
});
