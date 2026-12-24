import type { BallEvent, LiveEvent, MatchSnapshot } from "./contracts";

export const feedSize = 36;
export type Feed = Omit<MatchSnapshot, "predictionTarget"> & { balls: BallEvent[] };

export function initialFeed(snapshot: MatchSnapshot, history: BallEvent[]): Feed {
  const { matchId, gameId, seq, innings, battingTeam, bowlingTeam, score } = snapshot;
  const balls = history.filter((ball) => ball.gameId === gameId && ball.innings === innings);
  return {
    matchId, gameId, seq, innings, battingTeam, bowlingTeam, score,
    balls: balls.slice(-feedSize).reverse(),
  };
}

// A gap means reconnect from the unchanged cursor.
export function advanceFeed(feed: Feed, event: LiveEvent): Feed | null {
  if (event.type !== "ball" || event.matchId !== feed.matchId || event.seq <= feed.seq) return feed;
  if (event.seq !== feed.seq + 1) return null;
  const swap = event.innings !== feed.innings;
  const previous = swap || feed.gameId !== event.gameId ? [] : feed.balls;
  return {
    matchId: event.matchId, gameId: event.gameId, innings: event.innings,
    battingTeam: swap ? feed.bowlingTeam : feed.battingTeam,
    bowlingTeam: swap ? feed.battingTeam : feed.bowlingTeam,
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
