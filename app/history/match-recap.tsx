import type { Innings, Score } from "@/lib/contracts";
import { scoreMetrics } from "@/lib/t20";

type Card = {
  score: Score;
  batters: { name: string; runs: number; balls: number }[];
};

type Props = {
  feed: { battingTeam: string; bowlingTeam: string; scorecard: Partial<Record<Innings, Card>> };
  result: string | null;
  summaries: { innings: number; highlights: { text: string }[] }[];
};

export function MatchRecap({ feed, result, summaries }: Props) {
  return (
    <section aria-labelledby="recap" className="bg-surface p-4 sm:rounded-2xl sm:p-6">
      <h2 id="recap" className="text-sm font-bold text-muted">Match recap</h2>
      <p className="mt-1 text-xl font-bold tracking-tight text-field sm:text-2xl">{result}</p>
      <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2 sm:gap-6">
        {([1, 2] as const).map(innings => {
          const card = feed.scorecard[innings];
          if (!card) return null;
          const { score, batters } = card;
          const leader = batters.reduce((best, batter) => batter.runs > best.runs ? batter : best, batters[0]);
          const highlights = summaries.find(row => row.innings === innings)?.highlights;
          const highlight = highlights?.length === 3
            ? highlights.find(line => !line.text.startsWith("Final score:") && !line.text.startsWith("Legal balls faced:")) : undefined;
          return (
            <div key={innings} className="min-w-0 wrap-anywhere tabular-nums">
              <h3 className="font-bold">{innings === 1 ? feed.bowlingTeam : feed.battingTeam}</h3>
              <p className="text-xl font-black">
                {score.runs}/{score.wickets} <span className="text-sm font-medium text-muted">({scoreMetrics(score).overs} ov)</span>
              </p>
              {leader?.runs > 0 && <p className="mt-1">{leader.name} made {leader.runs} off {leader.balls}.</p>}
              {highlight && (
                <p className="mt-2 text-sm leading-6 text-muted">
                  <span className="font-bold text-club">AI-selected</span> · {highlight.text}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
