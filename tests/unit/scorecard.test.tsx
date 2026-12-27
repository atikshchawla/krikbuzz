import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Scorecard } from "@/app/scorecard";
import { playerProfiles } from "@/lib/player-profiles";
import { initialFeed } from "@/lib/live-feed";
import { opening, reduceBall } from "@/lib/t20";

function firstBall() {
  const home = { name: "Hawks", players: ["Ari", "Dev", "Sam"] };
  const away = { name: "Foxes", players: Array.from({ length: 11 }, (_, i) => i === 6 ? "Ari" : "Fox " + i) };
  const { ball } = reduceBall({ home, away }, opening, { noBalls: 1, batRuns: 4 });
  const ids = { matchId: "demo", gameId: "one", seq: 1 };
  return initialFeed({
    ...ids, innings: 1, score: ball.score, battingTeam: home.name, bowlingTeam: away.name,
    predictionTarget: null,
  }, [{ ...ball, ...ids, type: "ball", timestamp: "2026-01-01T00:00:00Z" }],
  { 1: home.players, 2: away.players });
}

test("profiles separate namesakes, unused players and figures with no legal deliveries", () => {
  const profiles = playerProfiles(firstBall());
  const namesakes = profiles.filter(player => player.name === "Ari");
  expect(namesakes).toHaveLength(2);
  expect(namesakes[0]).toMatchObject({ team: "Hawks", stats: {
    Runs: 4, Balls: 1, Fours: 1, Sixes: 0, "Strike rate": "400.00", Wickets: null,
  } });
  expect(namesakes[1]).toMatchObject({ team: "Foxes", stats: {
    Runs: null, Wickets: 0, Overs: "0.0", Conceded: 5, Economy: null,
  } });
  expect(profiles.find(player => player.name === "Sam")?.stats.Runs).toBeNull();
});

test("the scorecard names both tables and shows rates, extras and the unused XI", () => {
  const feed = firstBall();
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

test("the scorecard opens team-specific profiles from both tables and the unused lineup", () => {
  const html = renderToStaticMarkup(<Scorecard feed={firstBall()} />);
  for (const label of ["Ari, Hawks", "Ari, Foxes", "Sam, Hawks"]) {
    expect(html).toContain('aria-label="' + label + ' profile"');
  }
  expect(html).toContain('aria-label="Compare with"');
  expect(html).toContain('aria-label="Player"');
  expect(html).toContain("Compare players");
});
