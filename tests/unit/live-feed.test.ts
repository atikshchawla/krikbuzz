import { expect, test } from "bun:test";
import type { BallEvent, MatchSnapshot } from "@/lib/contracts";
import { advanceFeed, initialFeed, mergeCommentary } from "@/lib/live-feed";

const snapshot: MatchSnapshot = {
  matchId: "demo", gameId: "one", seq: 13, innings: 1, predictionTarget: null,
  battingTeam: "Hawks", bowlingTeam: "Foxes",
  score: { runs: 16, wickets: 1, legalBalls: 12, target: null },
};
const ball: BallEvent = {
  type: "ball", matchId: "demo", gameId: "one", seq: 14, innings: 1,
  over: 3, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej",
  timestamp: "2026-01-01T00:00:00Z", batRuns: 4, wicket: null,
  extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
  score: { runs: 20, wickets: 1, legalBalls: 13, target: null },
};

test("chases and new games change teams and clear the innings feed without resetting the cursor", () => {
  const chase: BallEvent = {
    ...ball, innings: 2, seq: 15, over: 1,
    score: { runs: 4, wickets: 0, legalBalls: 1, target: 21 },
  };
  const before = initialFeed({ ...snapshot, seq: 14, score: ball.score }, [ball]);
  const after = advanceFeed(before, chase)!;
  expect(after).toMatchObject({ battingTeam: "Foxes", innings: 2, balls: [chase] });
  expect(initialFeed({ ...snapshot, ...after }, [ball, chase])).toEqual(after);
  const next = { ...ball, gameId: "two", seq: 16 };
  expect(advanceFeed(after, next)).toMatchObject({
    battingTeam: "Hawks", bowlingTeam: "Foxes", gameId: "two", seq: 16, balls: [next],
  });
});

test("the viewer resumes at the last applied ball and never counts a replay twice", () => {
  const start = initialFeed(snapshot, []);
  expect(advanceFeed(start, { ...ball, seq: 15 })).toBeNull();
  expect(advanceFeed(start, { ...ball, matchId: "other" })).toEqual(start);
  expect(advanceFeed(start, {
    type: "commentary", matchId: "demo", ballSeq: 14, text: "Four",
  })).toEqual(start);
  const played = advanceFeed(start, ball)!;
  expect(advanceFeed(played, ball)).toMatchObject({
    seq: 14, score: { runs: 20 }, balls: [ball],
  });
});

test("delayed history merges with live lines by sequence and stays bounded", () => {
  const latest = { type: "commentary" as const, matchId: "demo", ballSeq: 41, text: "Four!" };
  const current = mergeCommentary({}, [latest]);
  const older = Array.from({ length: 40 }, (_, i) => ({ ...latest, ballSeq: i + 1, text: "No run." }));
  const merged = mergeCommentary(current, older);
  expect(merged[41]).toBe("Four!");
  expect(merged[40]).toBe("No run.");
  expect(merged[5]).toBeUndefined();
  expect(Object.keys(merged)).toHaveLength(36);
});
