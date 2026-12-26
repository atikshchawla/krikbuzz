import { useEffect, useState } from "react";
import type { BallEvent, BallsResponse } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import { filterDeliveries, filters, selectOver, type Filter } from "@/lib/commentary-filters";
import { DeliveryText, useCommentary } from "./commentary";
import { Marker, outcome } from "./delivery";
import styles from "./delivery.module.css";

type Props = {
  feed: Pick<Feed, "balls" | "matchId" | "gameId" | "innings">;
  cue?: number;
};

export function BallList({ feed, cue }: Props) {
  const { balls, matchId, innings } = feed;
  const { lines, status } = useCommentary(matchId, balls[0]?.seq ?? 0);
  const [filter, setFilter] = useState<Filter>("All");
  const [over, setOver] = useState(0);
  const latest = balls[0]?.over ?? 0;
  return (
    <section className="min-w-0 bg-surface pb-3 sm:rounded-2xl">
      <div className="space-y-2 border-b border-line px-3 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-lg font-bold tracking-tight sm:text-2xl">Ball by ball</h2>
          <select aria-label="Commentary over" value={over} disabled={!latest}
            onChange={(event) => setOver(Number(event.target.value))}
            className="min-h-9 rounded-lg border border-edge bg-surface px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
            <option value={0}>{balls.length ? "Latest " + balls.length : "Latest"}</option>
            {Array.from({ length: latest }, (_, index) => (
              <option key={latest - index} value={latest - index}>Over {latest - index}</option>
            ))}
          </select>
        </div>
        <div role="group" aria-label="Delivery type" className="flex flex-wrap rounded-2xl bg-canvas p-1 text-xs font-semibold min-[390px]:text-sm">
          {filters.map((label) => (
            <button key={label} type="button" aria-pressed={filter === label}
              onClick={() => setFilter(label)}
              className="min-h-9 grow cursor-pointer rounded-xl px-1 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 aria-pressed:bg-club aria-pressed:text-white">
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">
          Innings {innings}{status && " · " + status}
        </p>
      </div>
      <Deliveries key={over} feed={feed} over={over} filter={filter} lines={lines} cue={cue} />
    </section>
  );
}

function Deliveries({ feed, cue, over, filter, lines }: Props & {
  over: number; filter: Filter; lines: Record<number, string>;
}) {
  const { balls, matchId, gameId, innings } = feed;
  const [history, setHistory] = useState<BallEvent[] | null>();
  const [retry, setRetry] = useState(0);
  const missing = over > 0 && !balls.some((ball) => ball.over === over && ball.attempt === 1);

  useEffect(() => {
    if (!missing) return;
    const controller = new AbortController();
    async function load() {
      const query = new URLSearchParams({ gameId, innings: String(innings) });
      const url = "/api/matches/" + encodeURIComponent(matchId) + "/overs/" + over + "?" + query;
      const response = await fetch(url, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Over unavailable");
      const data: BallsResponse = await response.json();
      if (data.balls.at(-1)?.attempt !== 1) throw new Error("Missing over start");
      if (!controller.signal.aborted) setHistory(data.balls);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setHistory(null);
    });
    return () => controller.abort();
  }, [missing, matchId, gameId, innings, over, retry]);

  if (missing && !history) return (
    <p role="status" className="p-5 text-center text-muted">
      {history === null ? <>Over unavailable. <button type="button" className="min-h-10 text-club underline"
        onClick={() => { setHistory(undefined); setRetry(retry + 1); }}>Retry</button></> : "Loading over…"}
    </p>
  );
  const visible = filterDeliveries(over ? selectOver(balls, over, history ?? []) : balls, filter);
  if (!visible.length) return (
    <p role="status" className="px-5 py-8 text-center text-muted">
      {balls.length ? "No matching deliveries " + (over ? "in over " + over : "in recent play") + "." : "Waiting for the first ball."}
    </p>
  );
  return (
    <ol className="divide-y divide-line">
      {visible.map((ball) => (
        <li key={ball.seq} className={`flex items-center gap-2.5 px-4 py-4 first:bg-wash sm:gap-4 sm:px-6 ${ball.seq === cue ? styles.row : ""}`}>
          <span className="w-8 shrink-0 text-sm font-semibold text-muted tabular-nums"
            aria-label={`Over ${ball.over}, attempt ${ball.attempt}`}>
            {ball.over - 1}.{ball.attempt}
          </span>
          <div aria-hidden="true"><Marker ball={ball} /></div>
          <div className="min-w-0 grow wrap-anywhere">
            <p className="text-sm font-semibold sm:text-base">{ball.bowler + " to " + ball.striker}</p>
            <DeliveryText outcome={outcome(ball).text} line={lines[ball.seq]} />
          </div>
          <span className="text-sm font-semibold text-muted tabular-nums">{ball.score.runs}/{ball.score.wickets}</span>
        </li>
      ))}
    </ol>
  );
}
