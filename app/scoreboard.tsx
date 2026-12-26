import type { Feed } from "@/lib/live-feed";
import { scoreMetrics } from "@/lib/t20";

export function Crest({ team }: { team: string }) {
  const fox = team === "Summit Foxes";
  if (!fox && team !== "Harbour Hawks") return null;
  return (
    <svg aria-hidden="true" className="size-[1.55em] shrink-0" viewBox="0 0 40 44">
      <path fill={fox ? "#ffab62" : "#74e9ed"} d="M1 6 20 0l19 6v15q0 13-19 23Q1 34 1 21Z" />
      <path fill="var(--color-night)" d="M4 8 20 3l16 5v13q0 11-16 20Q4 32 4 21Z" />
      {fox ? <>
        <path fill="#ff9949" d="m7 9 10 7h6L33 9l-3 13 3 3-13 11L7 25l3-3Z" />
        <path fill="white" d="m7 25 10 2 3 6 3-6 10-2-13 12Z" />
        <path fill="var(--color-night)" d="m11 20 6 2 1 3-4-1Zm18 0-6 2-1 3 4-1Zm-12 11h6l-3 4Z" />
      </> : <>
        <path fill="#74e9ed" d="M5 12h19l5 5-13 11-7-6h6l-8-6h8Z" />
        <path fill="white" d="m10 16 18 2 5 4-1 5-4-3-11 10 2-8-7-5 9 1Z" />
        <path fill="var(--color-night)" d="m19 18 8 1-3 2Z" />
      </>}
    </svg>
  );
}

export function Scoreboard({ feed, status }: { feed: Feed; status: string }) {
  const { score, innings, battingTeam, bowlingTeam } = feed;
  const { overs, runRate } = scoreMetrics(score);
  const { legalBalls, runs, wickets, target } = score;
  const finished = wickets === 10 || legalBalls === 120;
  const chase = target === null ? null : runs >= target ? battingTeam + " won"
    : finished ? (runs === target - 1 ? "Match tied" : bowlingTeam + " won")
    : `${target - runs} needed from ${120 - legalBalls} ${legalBalls === 119 ? "ball" : "balls"}`;

  const previous = innings === 2 ? feed.scorecard[1]?.score : null;
  return (
    <section aria-label="Match score" className="sticky top-0 z-10 shrink-0 overflow-hidden bg-night text-white tabular-nums sm:rounded-2xl lg:static [@media(max-height:540px)]:static">
      <div className="bg-[url('/ground.svg')] bg-size-[auto_100%] bg-right-bottom bg-no-repeat px-4 py-3 sm:px-6 sm:py-5">
        <div className="flex items-center gap-3 text-xs font-semibold sm:text-sm">
          <span role="status" className="flex items-center gap-1.5 rounded-md bg-white/15 px-2 py-1">
            <span className={status === "Live" ? "size-2 rounded-full bg-signal" : "size-2 rounded-full bg-amber-300"} />
            {status}
          </span>
          T20 · {innings === 1 ? "1st" : "2nd"} innings
        </div>
        <h2 className="mt-2 flex items-center gap-2 text-lg font-bold tracking-tight sm:mt-4 sm:text-2xl">
          <Crest team={battingTeam} />{battingTeam}
        </h2>
        <div className="my-1 flex items-baseline gap-3">
          <strong className="text-5xl font-black tracking-tighter sm:text-7xl">{`${runs}/${wickets}`}</strong>
          <span className="font-semibold [text-shadow:0_1px_3px_var(--color-night)] sm:text-xl">{overs} ov</span>
        </div>
        <p className="flex items-center gap-1.5 text-sm font-semibold [text-shadow:0_1px_3px_var(--color-night)] sm:mt-3 sm:text-base">
          vs <Crest team={bowlingTeam} />{bowlingTeam}
          {previous && <span>{`${previous.runs}/${previous.wickets}`}</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-signal px-4 py-2 text-sm text-night sm:px-6 sm:py-3">
        <b className="text-base tracking-tight">{chase ?? (finished ? "Innings break" : legalBalls === 119 ? "1 ball left" : (120 - legalBalls) + " balls left")}</b>
        <div className="flex gap-3">
          {target !== null && <span>Target <b>{target}</b></span>}
          <span>Run rate <b>{runRate.toFixed(2)}</b></span>
        </div>
      </div>
    </section>
  );
}
