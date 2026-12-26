import type { BallEvent } from "./contracts";

export const filters = ["All", "Highlights", "Wickets", "Boundaries"] as const;
export type Filter = typeof filters[number];

export function filterDeliveries(balls: BallEvent[], filter: Filter) {
  if (filter === "All") return balls;
  return balls.filter(({ batRuns, wicket }) => {
    const boundary = batRuns === 4 || batRuns === 6;
    if (filter === "Boundaries") return boundary;
    if (filter === "Wickets") return !!wicket;
    return boundary || !!wicket;
  });
}

// Both sources are newest first. The live cursor remains authoritative.
export function selectOver(recent: BallEvent[], over: number, history: BallEvent[] = []) {
  const live = recent.filter((ball) => ball.over === over);
  const latest = recent[0];
  if (!latest) return [];
  const before = live.at(-1)?.seq ?? latest.seq + 1;
  return live.concat(history.filter((ball) =>
    ball.matchId === latest.matchId && ball.gameId === latest.gameId &&
    ball.innings === latest.innings && ball.over === over && ball.seq < before,
  ));
}
