import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Scorecard } from "@/app/scorecard";
import { initialFeed } from "@/lib/live-feed";
import { opening, reduceBall } from "@/lib/t20";

test("the scorecard names both tables and shows rates, extras and the unused XI", () => {
  const home = { name: "Hawks", players: ["Ari", "Dev", "Sam"] };
  const away = { name: "Foxes", players: Array(11).fill("Rai") };
  const { ball } = reduceBall({ home, away }, opening, { noBalls: 1, batRuns: 4 });
  const ids = { matchId: "demo", gameId: "one", seq: 1 };
  const feed = initialFeed({
    ...ids, innings: 1, score: ball.score, battingTeam: home.name, bowlingTeam: away.name,
    predictionTarget: null,
  }, [{ ...ball, ...ids, type: "ball", timestamp: "2026-01-01T00:00:00Z" }],
  { 1: home.players, 2: away.players });
  const html = renderToStaticMarkup(<Scorecard feed={feed} />);
  expect(html).toContain("Hawks batting");
  expect(html).toContain("Foxes bowling");
  expect(html).toContain("400.00");
  expect(html).toContain("Yet to bat");
  expect(html).toContain("Sam");
  expect(html).toContain("Extras");
  expect(html).not.toContain("Fall of wickets");
  expect(html).not.toMatch(/Infinity|NaN/);
});
