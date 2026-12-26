import type { Score } from "./contracts";
import type { Feed } from "./live-feed";
import { scoreMetrics } from "./t20";

type Snapshot = Pick<Feed, "battingTeam" | "bowlingTeam" | "innings" | "score"> & {
  scorecard: { 1?: { score: Score } };
};

function line(team: string, score: Score) {
  return { team, total: `${score.runs}/${score.wickets}`, overs: scoreMetrics(score).overs + " ov" };
}

function count(n: number, unit: string) {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

function context({ score, battingTeam, bowlingTeam }: Snapshot) {
  const { runs, wickets, legalBalls, target } = score;
  const done = legalBalls === 120 || wickets === 10;
  if (target === null) return done ? `Innings break · Target ${runs + 1}` : "First innings";
  if (runs >= target) return `${battingTeam} won by ${count(10 - wickets, "wicket")}`;
  if (!done) return `${target - runs} needed from ${count(120 - legalBalls, "ball")}`;
  const margin = target - 1 - runs;
  return margin ? `${bowlingTeam} won by ${count(margin, "run")}` : "Match tied";
}

export function scoreImage(snapshot: Snapshot) {
  const { battingTeam, bowlingTeam, score, innings, scorecard } = snapshot;
  const batting = line(battingTeam, score);
  if (innings === 1) {
    return {
      first: batting,
      second: { team: bowlingTeam, total: "Yet to bat", overs: "" },
      context: context(snapshot),
    };
  }
  const total = score.target === null ? "Unavailable" : count(score.target - 1, "run");
  return {
    first: scorecard[1] ? line(bowlingTeam, scorecard[1].score) : { team: bowlingTeam, total, overs: "" },
    second: batting,
    context: context(snapshot),
  };
}

export type ScoreImage = ReturnType<typeof scoreImage>;
