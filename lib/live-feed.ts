import type { BallEvent, LiveEvent, MatchSnapshot } from "./contracts";
import { recordBall, type Scorecard } from "./scorecard";

export const feedSize = 36;
export type Feed = Omit<MatchSnapshot, "predictionTarget"> & {
  balls: BallEvent[];
  scorecard: Scorecard;
};

export function initialFeed(snapshot: MatchSnapshot, history: BallEvent[]): Feed {
  const { matchId, gameId, seq, innings, battingTeam, bowlingTeam, score } = snapshot;
  const scorecard: Scorecard = {};
  const current = history.filter((ball) => ball.gameId === gameId && ball.seq <= seq);
  for (const ball of current) recordBall(scorecard, ball);
  const balls = current.filter((ball) => ball.innings === innings);
  return {
    matchId, gameId, seq, innings, battingTeam, bowlingTeam, score,
    balls: balls.slice(-feedSize).reverse(), scorecard,
  };
}

// A gap means reconnect from the unchanged cursor.
export function advanceFeed(feed: Feed, event: LiveEvent): Feed | null {
  if (event.type !== "ball" || event.matchId !== feed.matchId || event.seq <= feed.seq) return feed;
  if (event.seq !== feed.seq + 1) return null;
  const swap = event.innings !== feed.innings;
  const previous = swap || feed.gameId !== event.gameId ? [] : feed.balls;
  const scorecard = feed.gameId === event.gameId ? structuredClone(feed.scorecard) : {};
  recordBall(scorecard, event);
  return {
    scorecard,
    matchId: event.matchId, gameId: event.gameId, innings: event.innings,
    battingTeam: swap ? feed.bowlingTeam : feed.battingTeam,
    bowlingTeam: swap ? feed.battingTeam : feed.bowlingTeam,
    seq: event.seq, score: event.score, balls: [event, ...previous].slice(0, feedSize),
  };
}
