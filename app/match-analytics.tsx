"use client";

import { useState } from "react";
import type { Feed } from "@/lib/live-feed";
import { MatchTimeline } from "./match-timeline";
import { scoreMetrics } from "@/lib/t20";

export function MatchAnalytics({ feed }: { feed: Feed }) {
  return (
    <>
      <OverComparison feed={feed} />
      <MatchTimeline feed={feed} />
    </>
  );
}

function OverComparison({ feed }: { feed: Feed }) {
  const [metric, setMetric] = useState<"Score" | "Run rate">("Score");
  const [selected, setSelected] = useState<number | null>(null);
  const chasing = feed.innings === 2;
  const series = [
    { name: chasing ? feed.bowlingTeam : feed.battingTeam, color: "text-club", overs: feed.scorecard[1]?.overs ?? [] },
    { name: chasing ? feed.battingTeam : feed.bowlingTeam, color: "text-field", overs: feed.scorecard[2]?.overs ?? [] },
  ].slice(0, chasing ? 2 : 1);
  const count = Math.max(...series.map(team => team.overs.length));
  if (!count) return null;

  const latest = series.at(-1)!.overs.length || count;
  const over = Math.min(selected ?? latest, count);
  const lines = series.map(team => team.overs.map(score =>
    metric === "Score" ? score.runs : scoreMetrics(score).runRate));
  const peak = Math.max(1, Math.ceil(Math.max(...lines.flat())));
  const x = (number: number) => count === 1 ? 150 : 300 * (number - 1) / (count - 1);
  const y = (value: number) => 100 - 100 * value / peak;

  return (
    <details className="bg-surface px-3 sm:rounded-2xl sm:px-6">
      <summary className="cursor-pointer py-3 font-bold marker:text-club">Over by over</summary>
      <div className="flex items-center justify-between gap-2 text-sm">
        <div className="flex rounded-xl bg-canvas p-1">
          {(["Score", "Run rate"] as const).map(label => (
            <button key={label} type="button" aria-pressed={metric === label} onClick={() => setMetric(label)}
              className="min-h-11 rounded-lg px-3 font-semibold text-muted aria-pressed:bg-surface aria-pressed:text-club aria-pressed:shadow-sm">
              {label}
            </button>
          ))}
        </div>
        {chasing && <span className="font-semibold">Target {feed.score.target}</span>}
      </div>
      <div aria-hidden="true" className="mt-4 flex gap-2 text-xs tabular-nums text-muted">
        <div className="flex w-7 flex-col justify-between text-right"><span>{peak}</span><span>0</span></div>
        <div className="mx-2 my-2 flex-1 border-y border-line">
          <svg className="h-28 w-full overflow-visible sm:h-36" viewBox="0 0 300 100" preserveAspectRatio="none">
            <path d="M0 50H300" className="stroke-line" />
            <path d={`M${x(over)} 0v100`} className="stroke-edge" strokeDasharray="3 3" />
            {lines.map((values, i) => (
              <g key={i} className={series[i].color}>
                <polyline points={values.map((v, j) => `${x(j + 1)},${y(v)}`).join(" ")}
                  fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray={i ? "6 4" : undefined}
                  vectorEffect="non-scaling-stroke" />
                {values.map((v, j) => (
                  <circle key={j} cx={x(j + 1)} cy={y(v)} r={over === j + 1 ? 4 : 2} fill="currentColor" />
                ))}
              </g>
            ))}
          </svg>
        </div>
      </div>
      {count > 1 && (
        <div className="ml-9 text-xs text-muted">
          <div aria-hidden="true" className="flex justify-between"><span>1</span><span>{count}</span></div>
          <input type="range" min={1} max={count} value={over} aria-label="Inspect over"
            aria-valuetext={`Over ${over}`} onChange={event => setSelected(event.currentTarget.valueAsNumber)}
            className="block h-11 w-full cursor-pointer accent-club" />
        </div>
      )}
      <div className="flex min-h-11 items-center justify-between text-sm">
        <strong>Over {over}</strong>
        {count > 1 && <button type="button" onClick={() => setSelected(null)} aria-disabled={selected === null}
          className="min-h-11 px-2 font-semibold text-club underline aria-disabled:no-underline">
          {selected === null ? "Following latest" : "Show latest"}
        </button>}
      </div>
      <div aria-live="polite" aria-atomic="true" className="pb-3">
        <table className="w-full [&_th+th]:pl-2 text-right text-xs tabular-nums sm:text-sm">
          <caption className="sr-only">Cumulative scores and runs per over at over {over}</caption>
          <thead className="text-muted">
            <tr><th scope="col" className="text-left">Team</th><th scope="col">Overs</th>
              <th scope="col" aria-label="Runs this over">This over</th><th scope="col">Score</th><th scope="col">Run rate</th></tr>
          </thead>
          <tbody>
            {series.map(({ name, color, overs }, i) => {
              const score = overs[over - 1];
              return (
                <tr key={i} className="border-t border-line">
                  <th scope="row" className={`w-1/3 py-2 text-left ${color}`}>
                    <span aria-hidden="true" className={`mr-1 inline-block w-4 align-middle border-t-2 ${i ? "border-dashed" : ""}`} />
                    {name}
                  </th>
                  {score ? <>
                    <td>{scoreMetrics(score).overs}</td>
                    <td>{score.runs - (overs[over - 2]?.runs ?? 0)}</td>
                    <td className="font-bold">{score.runs}/{score.wickets}</td>
                    <td>{scoreMetrics(score).runRate.toFixed(2)}</td>
                  </> : <td colSpan={4} className="text-muted">No deliveries</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
