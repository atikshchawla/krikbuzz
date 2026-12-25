import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AskPanel } from "@/app/ask-panel";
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
