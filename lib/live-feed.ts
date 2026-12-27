import { fixtures } from "./demo-teams";
import type { BallEvent, LiveEvent, MatchSnapshot } from "./contracts";
import { recordBall, type Scorecard } from "./scorecard";

export const feedSize = 36;
export type Feed = Omit<MatchSnapshot, "predictionTarget"> & {
  balls: BallEvent[];
  scorecard: Scorecard;
  lineups: Record<1 | 2, string[]>;
};

export function initialFeed(
  snapshot: MatchSnapshot, history: BallEvent[], lineups: Feed["lineups"] = { 1: [], 2: [] },
): Feed {
  const { matchId, gameId, seq, innings, battingTeam, bowlingTeam, score } = snapshot;
  const scorecard: Scorecard = {};
  const current = history.filter((ball) => ball.gameId === gameId && ball.seq <= seq);
  for (const ball of current) recordBall(scorecard, ball);
  const balls = current.filter((ball) => ball.innings === innings);
  return {
    matchId, gameId, seq, innings, battingTeam, bowlingTeam, score,
    balls: balls.slice(-feedSize).reverse(), scorecard, lineups,
  };
}

// A gap means reconnect from the unchanged cursor.
export function advanceFeed(feed: Feed, event: LiveEvent): Feed | null {
  if (event.type !== "ball" || event.matchId !== feed.matchId || event.seq <= feed.seq) return feed;
  if (event.seq !== feed.seq + 1) return null;
  const swap = event.innings !== feed.innings;
  const previous = swap || feed.gameId !== event.gameId ? [] : feed.balls;
  const scorecard = feed.gameId === event.gameId ? structuredClone(feed.scorecard) : {};
  const change = feed.gameId !== event.gameId && event.teamChange;
  const fixture = change && fixtures.find(([a, b]) => a.name === change.battingTeam && b.name === change.bowlingTeam);
  recordBall(scorecard, event);
  return {
    scorecard, lineups: fixture ? { 1: fixture[0].players, 2: fixture[1].players } : feed.lineups,
    matchId: event.matchId, gameId: event.gameId, innings: event.innings,
    battingTeam: swap ? feed.bowlingTeam : feed.battingTeam,
    bowlingTeam: swap ? feed.battingTeam : feed.bowlingTeam,
    ...(feed.gameId !== event.gameId && event.teamChange),
    seq: event.seq, score: event.score, balls: [event, ...previous].slice(0, feedSize),
  };
}

export type CommentaryLine = Extract<LiveEvent, { type: "commentary" }>;

export function mergeCommentary(current: Record<number, string>, lines: CommentaryLine[]) {
  const merged = { ...current };
  for (const { ballSeq, text } of lines) merged[ballSeq] = text;
  const keys = Object.keys(merged).map(Number).sort((a, b) => b - a);
  for (const key of keys.slice(feedSize)) delete merged[key];
  return merged;
}
