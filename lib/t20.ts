import type { BallEvent, Innings, Score } from "./contracts";

export function scoreMetrics({ runs, legalBalls }: Pick<Score, "runs" | "legalBalls">) {
  return {
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? 6 * runs / legalBalls : 0,
  };
}

type Team = { name: string; players: string[] };
type Teams = { home: Team; away: Team };
export type Outcome = Partial<BallEvent["extras"]> & {
  batRuns?: number;
  dismissal?: string;
};
export type Position = {
  innings: Innings;
  score: Score;
  striker: number;
  nonStriker: number;
  attempt: number;
  freeHit: boolean;
};

export const opening: Position = {
  innings: 1, score: { runs: 0, wickets: 0, legalBalls: 0, target: null },
  striker: 0, nonStriker: 1, attempt: 0, freeHit: false,
};

export function reduceBall(teams: Teams, before: Position, outcome: Outcome) {
  const { innings, score, attempt } = before;
  const batting = innings === 1 ? teams.home : teams.away;
  const bowling = innings === 1 ? teams.away : teams.home;
  const { wides = 0, noBalls = 0, byes = 0, legByes = 0, batRuns = 0 } = outcome;
  const legalBalls = score.legalBalls + (wides || noBalls ? 0 : 1);
  const runs = score.runs + batRuns + wides + noBalls + byes + legByes;
  const dismissal = (before.freeHit || noBalls || wides) && outcome.dismissal !== "run out"
    ? undefined : outcome.dismissal;
  const wickets = score.wickets + (dismissal ? 1 : 0);
  const after = { ...score, legalBalls, runs, wickets };
  const over = Math.floor(score.legalBalls / 6) + 1;
  const completed = legalBalls === over * 6;
  let { striker, nonStriker } = before;
  const ball = {
    innings, over, attempt: attempt + 1, batRuns, score: after,
    extras: { wides, noBalls, byes, legByes },
    wicket: dismissal ? { player: batting.players[striker], kind: dismissal } : null,
    striker: batting.players[striker], nonStriker: batting.players[nonStriker],
    bowler: bowling.players[6 + (over - 1) % 5],
  };
  if (legalBalls === 120 || wickets === 10 || (score.target !== null && runs >= score.target)) {
    if (innings === 1) {
      const next: Position = { ...opening, innings: 2, score: { ...opening.score, target: runs + 1 } };
      return { ball, next, end: "innings" as const };
    }
    if (score.target === null) throw new Error("Missing chase target");
    const result = runs === score.target - 1 ? "Tie"
      : (runs >= score.target ? batting.name : bowling.name) + " won";
    return { ball, next: opening, end: { result } };
  }
  if (ball.wicket) striker = wickets + 1;
  // The automatic penalty run on a wide or no-ball doesn't change ends.
  if ((batRuns + byes + legByes + Math.max(0, wides - 1)) % 2) {
    [striker, nonStriker] = [nonStriker, striker];
  }
  if (completed) [striker, nonStriker] = [nonStriker, striker];
  const freeHit = noBalls > 0 || (before.freeHit && wides > 0);
  const next = { innings, score: after, striker, nonStriker, freeHit, attempt: completed ? 0 : ball.attempt };
  return { ball, next, end: completed ? "over" as const : undefined };
}
