import { useState } from "react";
import type { Feed } from "@/lib/live-feed";
import { scoreMetrics } from "@/lib/t20";

const control = "min-h-11 rounded-lg px-2 font-semibold aria-pressed:bg-wash text-club focus-visible:outline-2 focus-visible:outline-club disabled:text-muted disabled:opacity-60";

export function MatchTimeline({ feed }: { feed: Feed }) {
  const [selected, setSelected] = useState<number | null>(null);
  const moments = [...(feed.scorecard[1]?.moments ?? []), ...(feed.scorecard[2]?.moments ?? [])];
  const last = moments.length - 1;
  const index = selected ?? last;
  const moment = moments[index];
  if (!moment) return null;
  const { innings, score, over, attempt, label, striker, bowler, outcome } = moment;
  const team = innings === feed.innings ? feed.battingTeam : feed.bowlingTeam;

  return (
    <details className="bg-surface px-3 sm:rounded-2xl sm:px-6">
      <summary className="cursor-pointer py-3 font-bold marker:text-club">Match timeline</summary>
      <div className="text-sm tabular-nums">
        <select aria-label="Jump to moment" value={index} onChange={event => setSelected(Number(event.target.value))}
          className="min-h-11 w-full rounded-lg border border-edge bg-surface px-2 font-semibold focus-visible:outline-club">
          {moments.map((item, i) => (
            <option key={i} value={i}>
              {item.innings === 1 ? "1st" : "2nd"} · Over {item.over} · {item.label} · {item.score.runs}/{item.score.wickets}
            </option>
          ))}
        </select>
        <div aria-live="polite" aria-atomic="true" className="mt-3 wrap-anywhere border-l-4 border-field bg-wash p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 font-bold">
            <span>{team} · {innings === 1 ? "1st" : "2nd"} innings</span>
            <span className="text-lg">{score.runs}/{score.wickets} <span className="text-xs font-normal text-muted">{scoreMetrics(score).overs} ov</span></span>
          </div>
          <p className="text-muted">Over {over} · Attempt {attempt}{score.target !== null && ` · Target ${score.target}`}</p>
          <h3 className="mt-2 text-lg font-bold text-field">{label}</h3>
          <p>{bowler} to {striker} · {outcome}</p>
        </div>
        <div className="flex flex-wrap items-center justify-between py-1">
          <button type="button" className={control} disabled={!index} onClick={() => setSelected(index - 1)}>Previous</button>
          <span className="text-xs text-muted">{index + 1} of {moments.length}</span>
          <button type="button" className={control} disabled={index === last} onClick={() => setSelected(index + 1)}>Next</button>
          <button type="button" className={control} aria-pressed={selected === null} title="Follow the latest moment" onClick={() => setSelected(null)}>Latest</button>
        </div>
      </div>
    </details>
  );
}
