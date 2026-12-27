import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BallList } from "@/app/ball-list";
import type { BallEvent } from "@/lib/contracts";

const boundary: BallEvent = {
  type: "ball", matchId: "demo", gameId: "one", seq: 14, innings: 1,
  over: 3, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej",
  timestamp: "2026-01-01T00:00:00Z", batRuns: 4, wicket: null,
  extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
  score: { runs: 20, wickets: 1, legalBalls: 13, target: null },
};

test("the latest delivery leads the feed once, before filters and older play", () => {
  const prior = { ...boundary, seq: 13, over: 2, attempt: 6, bowler: "Raj" };
  const html = renderToStaticMarkup(<BallList feed={{ ...boundary, balls: [boundary, prior] }} />);
  expect(html.split("Tej to Ari")).toHaveLength(2);
  expect(html.indexOf("Tej to Ari")).toBeLessThan(html.indexOf("Commentary over"));
  expect(html.indexOf("Raj to Ari")).toBeGreaterThan(html.indexOf("Delivery type"));
});

test("the commentary language defaults to English for server rendering", () => {
  const html = renderToStaticMarkup(<BallList feed={{ ...boundary, balls: [boundary] }} />);
  expect(html).toContain('aria-label="Commentary language"');
  expect(html).toContain('value="en" selected=""');
  expect(html).toContain("हिन्दी");
  expect(html).toContain("Hinglish");
});
