import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MatchRecap } from "@/app/history/match-recap";

const feed = {
  bowlingTeam: "North", battingTeam: "South",
  scorecard: {
    1: {
      score: { runs: 152, wickets: 6, legalBalls: 120, target: null },
      batters: [{ name: "Roy", runs: 7, balls: 9 }, { name: "Ali", runs: 62, balls: 45 }],
    },
    2: {
      score: { runs: 154, wickets: 3, legalBalls: 113, target: 153 },
      batters: [{ name: "Sen", runs: 71, balls: 50 }],
    },
  },
};

test("without summaries the official result and both batting lines stand alone", () => {
  const html = renderToStaticMarkup(<MatchRecap feed={feed} result="South won by 7 wickets" summaries={[]} />);
  expect(html).toContain("South won by 7 wickets");
  expect(html).toMatch(/North.*152\/6.*20\.0.*Ali made 62 off 45.*South.*154\/3.*18\.5.*Sen made 71 off 50/);
  expect(html).not.toContain("AI");
});

test("only the innings with saved selections labels a highlight, skipping the repeated score", () => {
  const highlights = [
    { text: "Final score: 154/3." },
    { text: "Highest over total: 18 in over 9." },
    { text: "The target of 153 was reached." },
  ];
  const html = renderToStaticMarkup(<MatchRecap feed={feed} result="South won by 7 wickets"
    summaries={[{ innings: 2, highlights }]} />);
  expect(html.match(/AI-selected/g)).toHaveLength(1);
  expect(html).toMatch(/Sen made.*AI-selected.*Highest over total: 18 in over 9\./);
  expect(html).not.toContain("Final score");
});

test("a tie keeps innings order and prefers selected moments over ball counts", () => {
  const tied = { ...feed, scorecard: { ...feed.scorecard,
    2: { ...feed.scorecard[2], score: { runs: 152, wickets: 3, legalBalls: 120, target: 153 } },
  } };
  const lines = (score: string, moment: string) =>
    [score, "Legal balls faced: 120.", moment].map(text => ({ text }));
  const html = renderToStaticMarkup(<MatchRecap feed={tied} result="Tie" summaries={[
    { innings: 2, highlights: lines("Final score: 152/3.", "The first wicket fell in over 4.") },
    { innings: 1, highlights: lines("Final score: 152/6.", "Highest over total: 16 in over 7.") },
  ]} />);
  expect(html).toMatch(/Tie.*North.*AI-selected.*16 in over 7.*South.*AI-selected.*wicket fell in over 4/);
});
