import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AskPanel } from "@/app/ask-panel";
import { followUps } from "@/lib/ask-suggestions";
import { initialFeed } from "@/lib/live-feed";
import { opening } from "@/lib/t20";

test("Ask offers a labelled text question and examples even before the first delivery", () => {
  const feed = initialFeed({
    matchId: "demo", gameId: "one", seq: 0, innings: 1, score: opening.score,
    battingTeam: "Hawks", bowlingTeam: "Foxes", predictionTarget: null,
  }, []);
  const html = renderToStaticMarkup(<AskPanel feed={feed} status="Live" />);
  expect(html).toContain("Ask the match");
  expect(html).toContain('for="ask-question"');
  expect(html).toContain('id="ask-question"');
  expect(html).toContain("Who is the top scorer?");
  expect(html).toContain('role="status"');
});

test("suggestions track available innings and clear when a new game starts", () => {
  const snapshot = { matchId: "demo", gameId: "one", seq: 2, innings: 2 as const, score: opening.score,
    battingTeam: "Hawks", bowlingTeam: "Foxes", predictionTarget: null };
  const ball = { type: "ball" as const, matchId: "demo", gameId: "one", seq: 1, innings: 1 as const,
    over: 1, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej", batRuns: 4, wicket: null,
    timestamp: "2026-01-01T00:00:00Z", extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
    score: { runs: 4, wickets: 0, legalBalls: 1, target: null } };
  const history = [ball, { ...ball, seq: 2, innings: 2 as const }];
  const panel = (feed: ReturnType<typeof initialFeed>) => renderToStaticMarkup(<AskPanel feed={feed} status="Live" />);
  const first = panel(initialFeed({ ...snapshot, innings: 1, seq: 1 }, history));
  expect(first).toContain("Latest partnership?");
  expect(first).toContain("Bowling figures?");
  expect(first).toContain("How many fours and sixes?");
  expect(first).not.toContain("Compare innings");
  expect(panel(initialFeed(snapshot, history))).toContain("Compare innings");
  const reset = panel(initialFeed({ ...snapshot, gameId: "new", innings: 1 }, history));
  expect(reset).not.toContain("Compare innings");
  expect(reset).not.toContain("Latest partnership?");
});

test("follow-up chips offer only recorded innings outside the previous scope", () => {
  expect(followUps("topScorer.0.signature", [1, 2])).toEqual(["And in the first innings?", "And in the second innings?"]);
  expect(followUps("score.2.signature", [1, 2])).toEqual(["And in the first innings?"]);
  expect(followUps("extras.1.signature", [1])).toEqual([]);
  expect(followUps(null, [1, 2])).toEqual([]);
});
