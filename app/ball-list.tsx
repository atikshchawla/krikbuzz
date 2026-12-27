import { useEffect, useState } from "react";
import type { BallEvent, BallsResponse } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import { filterDeliveries, filters, selectOver, type Filter } from "@/lib/commentary-filters";
import type { CommentaryLanguage } from "@/lib/commentary-display";
import { DeliveryText, useCommentary, useCommentaryLanguage } from "./commentary";
import { Marker } from "./delivery";
import { CommentarySpeech } from "./commentary-speech";
import styles from "./delivery.module.css";

type Props = {
  feed: Pick<Feed, "balls" | "matchId" | "gameId" | "innings">;
  cue?: number;
};

export function BallList({ feed, cue }: Props) {
  const { balls, matchId, innings } = feed;
  const { language, choose } = useCommentaryLanguage();
  const { lines, status: aiStatus } = useCommentary(matchId, balls[0]?.seq ?? 0);
  const status = language === "en" ? aiStatus : null;
  const [filter, setFilter] = useState<Filter>("All");
  const [over, setOver] = useState(0);
  const latest = balls[0]?.over ?? 0;
  const lead = !over && filter === "All" ? balls[0] : undefined;
  return (
    <section className="min-w-0 bg-surface sm:rounded-b-xl">
      {lead && (
        <div className={`border-b border-line bg-wash ${lead.seq === cue ? styles.row : ""}`}>
          <h2 className="sr-only">Latest delivery</h2>
          <Delivery language={language} ball={lead} line={lines[lead.seq]} lead />
        </div>
      )}
      <div className="border-b border-line px-3 pt-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">Ball by ball</h2>
          <CommentarySpeech ball={balls[0]?.seq === cue ? balls[0] : undefined}
            language={language} line={cue === undefined ? undefined : lines[cue]} />
          <div className="flex grow flex-wrap items-center justify-between gap-2 sm:grow-0">
            <select aria-label="Commentary language" value={language}
              onChange={(event) => choose(event.target.value)}
              className="min-h-10 rounded-lg border border-edge bg-surface px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
              <option lang="en" value="en">English</option>
              <option lang="hi" value="hi">हिन्दी</option>
              <option lang="hi-Latn" value="hi-Latn">Hinglish</option>
            </select>
            <select aria-label="Commentary over" value={over} disabled={!latest}
              onChange={(event) => setOver(Number(event.target.value))}
              className="min-h-10 rounded-lg border border-edge bg-surface px-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
              <option value={0}>{balls.length ? "Latest " + balls.length : "Latest"}</option>
              {Array.from({ length: latest }, (_, index) => (
                <option key={latest - index} value={latest - index}>Over {latest - index}</option>
              ))}
            </select>
          </div>
        </div>
        <div role="group" aria-label="Delivery type" className="mt-1 flex flex-wrap justify-between text-xs font-bold min-[390px]:text-sm">
          {filters.map((label) => (
            <button key={label} type="button" aria-pressed={filter === label}
              onClick={() => setFilter(label)}
              className="min-h-11 cursor-pointer border-b-[3px] border-transparent px-1 pt-1 text-muted hover:text-ink focus-visible:outline-2 aria-pressed:border-club aria-pressed:text-club">
              {label}
            </button>
          ))}
        </div>
        <p className={status ? "pb-2 text-xs text-muted" : "sr-only"}>
          Innings {innings}{status && " · " + status}
        </p>
      </div>
      <Deliveries language={language} key={over} cue={cue} feed={feed} over={over} filter={filter} lines={lines} omitLead={!!lead} />
    </section>
  );
}

function Deliveries({ feed, cue, omitLead, over, filter, lines, language }: Props & {
  language: CommentaryLanguage;
  omitLead: boolean; over: number; filter: Filter; lines: Record<number, string>;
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
  if (omitLead && visible.length === 1) return null;
  return (
    <ol className="divide-y divide-line">
      {visible.slice(omitLead ? 1 : 0).map((ball) => (
        <li key={ball.seq} className={ball.seq === cue ? styles.row : undefined}>
          <Delivery language={language} ball={ball} line={lines[ball.seq]} />
        </li>
      ))}
    </ol>
  );
}

function Delivery({ ball, line, lead, language }: { language: CommentaryLanguage; ball: BallEvent; line?: string; lead?: boolean }) {
  return (
    <div className="flex items-start gap-2.5 px-3 py-4 sm:gap-4 sm:px-6">
      <div className="flex shrink-0 flex-col items-center gap-1 sm:flex-row sm:gap-3">
        <span className="text-xs font-bold text-muted tabular-nums sm:w-8 sm:text-sm">
          <span className="sr-only">Over {ball.over}, attempt {ball.attempt}</span>
          <span aria-hidden="true">{ball.over - 1}.{ball.attempt}</span>
        </span>
        <div aria-hidden="true"><Marker ball={ball} /></div>
      </div>
      <div className="min-w-0 grow wrap-anywhere">
        <p lang={language} className={lead ? "text-lg leading-6 font-extrabold tracking-tight sm:text-xl" : "text-sm leading-6 font-semibold sm:text-base"}>
          {language === "en" ? ball.bowler + " to " + ball.striker
            : ball.bowler + (language === "hi" ? " की गेंद पर " : " ki ball par ") + ball.striker}
        </p>
        <DeliveryText language={language} ball={ball} line={line} />
      </div>
      <span className="text-sm font-bold text-muted tabular-nums">{ball.score.runs}/{ball.score.wickets}</span>
    </div>
  );
}
