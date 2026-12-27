import type { Feed } from "./live-feed";
import type { InningsCard } from "./scorecard";

export const wicketPoints = 20;

function contributions(team: string, batting: InningsCard, bowling: InningsCard) {
  const runs = new Map(batting.batters.map(b => [b.name, b.runs]));
  const wickets = new Map(bowling.bowlers.map(b => [b.name, b.wickets]));
  const names = new Set([...runs.keys(), ...wickets.keys()]);
  return Array.from(names, name => {
    const r = runs.get(name) ?? 0;
    const w = wickets.get(name) ?? 0;
    return { team, name, runs: r, wickets: w, points: r + w * wicketPoints };
  });
}

function exhausted({ score }: InningsCard) {
  return score.wickets === 10 || score.legalBalls === 120;
}

export function playerOfMatch({ innings, scorecard, battingTeam, bowlingTeam }: Feed) {
  const first = scorecard[1];
  const second = scorecard[2];
  if (innings !== 2 || !first || !second || !exhausted(first)) return [];
  const { target, runs } = second.score;
  if (target !== first.score.runs + 1 || (!exhausted(second) && runs < target)) return [];

  const players = [
    ...contributions(bowlingTeam, first, second),
    ...contributions(battingTeam, second, first),
  ];
  const best = Math.max(...players.map(player => player.points));
  return best > 0 ? players.filter(player => player.points === best) : [];
}
