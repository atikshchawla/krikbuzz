import { useState } from "react";
import { useAuxiliary } from "./use-auxiliary";
import type { BallEvent } from "@/lib/contracts";
import styles from "./delivery.module.css";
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

function Celebration({ ball }: { ball: BallEvent }) {
  const kind = ball.wicket ? "wicket" : ball.batRuns === 6 ? "six" : ball.batRuns === 4 ? "four" : null;
  if (!kind) return null;
  return (
    <div aria-hidden="true" className={`${styles.badge} ${styles[kind]}`}>
      <svg viewBox="0 0 96 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
        {kind === "wicket" ? <>
          <path d="M38 42V20m10 22V20m10 22V20" strokeWidth="5" />
          <path className={styles.bails} d="m30 14-9-6m41 4 11-7" strokeWidth="4" />
          <path d="m19 24 8 1m43-3 8-3" />
          <circle cx="63" cy="32" r="6" fill="currentColor" />
        </> : kind === "six" ? <>
          <path className={styles.trace} pathLength="1" d="M10 41Q41 1 71 11" />
          <path d="m83 23 2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM25 8v8m-4-4h8" />
          <circle className={styles.loft} cx="71" cy="11" r="6" fill="currentColor" />
        </> : <>
          <path d="M8 40h80M17 16h25M8 23h45m-25 7h15" />
          <path className={styles.trace} pathLength="1" d="m41 12 18 21 18-12" />
          <circle className={styles.drive} cx="77" cy="21" r="6" fill="currentColor" />
        </>}
      </svg>
      {kind.toUpperCase()}
    </div>
  );
}

function Viewers({ matchId, live }: { matchId: string; live: boolean }) {
  const [count, setCount] = useState<number | null>(null);
  useAuxiliary(matchId, "viewers", event => {
    setCount(Number.isSafeInteger(event.count) && event.count > 0 ? event.count : null);
  }, () => setCount(null));
  if (!live || count === null) return null;
  return (
    <span className="ml-auto whitespace-nowrap rounded-md bg-night/85 px-1.5 py-1 text-signal" title="Active connections, including separate tabs">
      {count.toLocaleString("en-US")} connected
    </span>
  );
}

export function Scoreboard({ feed, status, delivery }: { feed: Feed; status: string; delivery?: BallEvent }) {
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
      <div className="relative bg-[url('/ground.svg')] bg-size-[auto_100%] bg-right-bottom bg-no-repeat px-4 py-3 sm:px-6 sm:py-5">
        {delivery && <Celebration key={delivery.seq} ball={delivery} />}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold sm:text-sm">
          <span role="status" className="flex items-center gap-1.5 rounded-md bg-white/15 px-2 py-1">
            <span className={status === "Live" ? "size-2 rounded-full bg-signal" : "size-2 rounded-full bg-amber-300"} />
            {status}
          </span>
          T20 · {innings === 1 ? "1st" : "2nd"} innings
          <Viewers key={feed.matchId} matchId={feed.matchId} live={status === "Live"} />
        </div>
        <h2 className="mt-2 flex items-center gap-2 text-lg font-bold tracking-tight sm:mt-4 sm:text-2xl">
          <Crest team={battingTeam} />{battingTeam}
        </h2>
        <div className="my-1 flex items-baseline gap-3">
          <strong key={feed.seq} className={`text-5xl font-black tracking-tighter sm:text-7xl ${delivery ? styles.score : ""}`}>{`${runs}/${wickets}`}</strong>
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
