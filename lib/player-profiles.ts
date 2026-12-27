import type { Feed } from "./live-feed";
import { scoreMetrics } from "./t20";

export function playerProfiles({ scorecard, lineups, innings, battingTeam, bowlingTeam }: Feed) {
  return ([1, 2] as const).flatMap(side => {
    const team = innings === side ? battingTeam : bowlingTeam;
    const batting = scorecard[side]?.batters ?? [];
    const bowling = scorecard[side === 1 ? 2 : 1]?.bowlers ?? [];
    const names = new Set([...lineups[side], ...batting.map(b => b.name), ...bowling.map(b => b.name)]);
    return Array.from(names, name => {
      const bat = batting.find(b => b.name === name);
      const bowl = bowling.find(b => b.name === name);
      const metrics = bowl && scoreMetrics(bowl);
      return {
        id: side + ":" + name, name, team,
        stats: {
          Runs: bat?.runs ?? null,
          Balls: bat?.balls ?? null,
          "Strike rate": bat?.balls ? (100 * bat.runs / bat.balls).toFixed(2) : null,
          Fours: bat?.fours ?? null,
          Sixes: bat?.sixes ?? null,
          Wickets: bowl?.wickets ?? null,
          Overs: metrics?.overs ?? null,
          Maidens: bowl?.maidens ?? null,
          Conceded: bowl?.runs ?? null,
          Economy: bowl?.legalBalls && metrics ? metrics.runRate.toFixed(2) : null,
        },
      };
    });
  });
}
