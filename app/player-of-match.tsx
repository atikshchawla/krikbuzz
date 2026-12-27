import { PlayerName } from "./player-profiles";
import type { Feed } from "@/lib/live-feed";
import { playerOfMatch, wicketPoints } from "@/lib/player-of-match";

export function PlayerOfMatch({ feed }: { feed: Feed }) {
  const winners = playerOfMatch(feed);
  if (!winners.length) return null;

  return (
    <section aria-label="Player of the Match" className="bg-surface px-3 py-4 sm:rounded-2xl sm:px-6">
      <h3 className="text-sm font-bold text-field">
        Player of the Match{winners.length > 1 && " · Shared"}
      </h3>
      <ul role="list" className="divide-y divide-line tabular-nums">
        {winners.map(({ name, team, runs, wickets, points }) => (
          <li key={JSON.stringify([team, name])} className="py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="wrap-anywhere text-xl font-bold tracking-tight sm:text-2xl">
                <PlayerName name={name} team={team} /> <span className="text-sm font-medium tracking-normal text-muted">{team}</span>
              </p>
              <strong className="text-club">{points} {points === 1 ? "point" : "points"}</strong>
            </div>
            <p className="text-sm">
              {runs} {runs === 1 ? "run" : "runs"} · {wickets} {wickets === 1 ? "wicket" : "wickets"}
            </p>
          </li>
        ))}
      </ul>
      <details className="border-t border-line text-sm">
        <summary className="cursor-pointer pt-3 font-semibold text-club">How points work</summary>
        <p className="mt-2 max-w-prose text-muted">
          1 point per run off the bat and {wicketPoints} points per wicket credited to the bowler.
          Extras, run-outs and fielding earn no points. Players from either team can win.
          Equal top scores share the award.
        </p>
      </details>
    </section>
  );
}
