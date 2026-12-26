"use client";

import { useSearchParams } from "next/navigation";
import { useState, type ComponentType } from "react";
import type { BallEvent } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import styles from "./delivery.module.css";
import { Scoreboard } from "./scoreboard";
import { PredictionsPanel } from "./predictions-panel";
import { ChatPanel } from "./chat-panel";
import { AskPanel } from "./ask-panel";
import { Scorecard } from "./scorecard";
import { Leaderboard } from "./leaderboard";
import { useLiveFeed } from "./use-live-feed";
import { WicketAlerts } from "./wicket-alerts";
import { InningsSummaries } from "./innings-summaries";
import { DeliveryText, useCommentary } from "./commentary";

function outcome({ batRuns, extras, wicket }: BallEvent) {
  const { wides, noBalls, byes, legByes } = extras;
  const runs = batRuns + wides + noBalls + byes + legByes;
  const special = wicket || batRuns === 4 || batRuns === 6;
  const label = wicket ? "W" : wides ? "Wd" : noBalls ? "Nb" : byes ? "B" : legByes ? "Lb" : runs;
  const color = wicket ? "bg-wicket text-white"
    : batRuns === 6 ? "bg-six text-white"
    : batRuns === 4 ? "bg-field text-white"
    : runs ? "bg-mint text-field" : "bg-canvas text-muted";
  const extra = wides ? "Wide" : noBalls ? "No-ball" : byes ? "Bye" : legByes ? "Leg bye" : null;
  const text = wicket ? "Out, " + wicket.kind
    : extra ? extra + " · " + runs + (runs === 1 ? " run" : " runs")
    : batRuns === 6 ? "Six!" : batRuns === 4 ? "Four!"
    : runs === 0 ? "Dot ball" : runs === 1 ? "1 run" : runs + " runs";
  return { color, text, label, runs, special };
}

function Marker({ ball }: { ball: BallEvent }) {
  const { color, text, label } = outcome(ball);
  return (
    <span aria-label={text} role="img" className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold sm:size-9 ${color}`}>
      {label}
    </span>
  );
}

function Over({ balls, cue }: { balls: BallEvent[]; cue?: number }) {
  const attempts = balls.filter((ball) => ball.over === balls[0].over).reverse();
  const runs = attempts.reduce((total, ball) => total + outcome(ball).runs, 0);
  const legal = attempts.filter((ball) => !ball.extras.wides && !ball.extras.noBalls).length;
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 bg-surface px-4 py-4 sm:rounded-2xl sm:px-6">
      <div className="flex flex-col">
        <h2 className="text-base font-bold lg:text-lg">Over {balls[0]?.over ?? 1}</h2>
        <p className="text-sm font-medium text-muted">{runs} {runs === 1 ? "run" : "runs"}</p>
      </div>
      <div className="flex flex-wrap gap-0.5 min-[350px]:gap-1.5">
        {attempts.map((ball) => (
          <span key={ball.seq} className={ball.seq === cue ? styles.marker : undefined}>
            <Marker ball={ball} />
          </span>
        ))}
        {Array.from({ length: 6 - legal }, (_, i) => (
          <span key={i} aria-hidden="true" className="size-8 rounded-full border border-dashed border-edge sm:size-9" />
        ))}
      </div>
    </section>
  );
}

function BallList({ balls, matchId, cue }: { balls: BallEvent[]; matchId: string; cue?: number }) {
  const { lines, status } = useCommentary(matchId, balls[0]?.seq ?? 0);
  const [highlights, setHighlights] = useState(false);
  const visible = highlights ? balls.filter((ball) => outcome(ball).special) : balls;
  return (
    <section className="min-w-0 bg-surface pb-3 sm:mt-0 sm:rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-3 sm:px-6 sm:py-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight sm:text-2xl">Ball by ball</h2>
          {status && <p className="text-xs text-muted">{status}</p>}
        </div>
        <div className="flex rounded-full bg-canvas p-1 text-xs min-[360px]:text-sm font-semibold">
          {["All", "Highlights"].map((label, index) => (
            <button key={label} type="button" aria-pressed={highlights === Boolean(index)}
              onClick={() => setHighlights(Boolean(index))}
              className="min-h-9 cursor-pointer rounded-full px-2 min-[360px]:px-3 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 aria-pressed:bg-club aria-pressed:text-white sm:px-4">
              {label}
            </button>
          ))}
        </div>
      </div>
      {!visible.length && (
        <p className="px-5 py-10 text-center text-muted">
          {balls.length ? "No fours, sixes or wickets in the recent deliveries." : "Waiting for the first ball."}
        </p>
      )}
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
    </section>
  );
}

export type PanelProps = { feed: Feed; status: string };

// Register a panel only when its component ships. The feed stays alongside
// the selected panel on desktop and is the default destination on mobile.
const panels: { id: string; label: string; Component: ComponentType<PanelProps> }[] = [
  { id: "scorecard", label: "Scorecard", Component: Scorecard },
  { id: "predictions", label: "Predictions", Component: PredictionsPanel },
  { id: "leaderboard", label: "Leaderboard", Component: Leaderboard },
  { id: "chat", label: "Chat", Component: ChatPanel },
  { id: "ask", label: "Ask", Component: AskPanel },
];

function Navigation({ active, desktop = false }: { active: string; desktop?: boolean }) {
  const links = desktop ? panels : [{ id: "feed", label: "Feed" }, ...panels];
  return (
    <nav aria-label="Match centre" className={`border-b border-line bg-surface sm:overflow-hidden sm:rounded-2xl ${desktop ? "hidden lg:flex" : "grid grid-cols-3 sm:flex lg:hidden"}`}>
      {links.map(({ id, label }) => (
        <a key={id} href={`?panel=${id}`}
          aria-current={id === active ? "page" : undefined}
          className={`flex min-h-12 grow items-center justify-center border-b-[3px] pt-1 text-[13px] font-bold hover:bg-wash focus-visible:outline-2 focus-visible:-outline-offset-4 min-[360px]:text-sm ${active === id ? "border-club bg-wash text-club" : "border-transparent text-muted"}`}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
            event.preventDefault();
            if (active !== id) window.history.pushState(null, "", event.currentTarget.href);
          }}>
          {label}
        </a>
      ))}
    </nav>
  );
}

export function MatchCentre({ initial }: { initial: Feed }) {
  const { feed, status, updated, offline, delivery: latest } = useLiveFeed(initial);
  const requested = useSearchParams().get("panel");
  const selected = offline ? panels[0] : panels.find(({ id }) => id === requested);
  const { id, Component } = selected ?? panels[0];
  return (
    <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-2 pb-8 sm:gap-4 sm:px-8 sm:pt-6 lg:grid-cols-[minmax(0,0.93fr)_minmax(0,1.07fr)] lg:gap-5">
      <div className="contents lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100dvh-2rem)] lg:flex-col lg:gap-4 lg:[@media(max-height:540px)]:static lg:[@media(max-height:540px)]:max-h-none">
        <Scoreboard feed={feed} status={status} delivery={latest} />
        {offline ? (
          <p role="status" className="bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:rounded-xl">
            Score may be out of date. {updated && "Last updated " + new Date(updated).toLocaleString()}
          </p>
        ) : <Navigation active={selected?.id ?? "feed"} />}
        <div className={`min-h-0 space-y-2 sm:space-y-4 lg:block lg:overflow-y-auto lg:[scrollbar-width:thin] lg:[scrollbar-color:var(--color-edge)_transparent] lg:rounded-2xl ${selected ? "hidden" : ""}`}>
          <Over balls={feed.balls} cue={latest?.seq} />
          {!offline && <WicketAlerts />}
          {!offline && <InningsSummaries key={feed.gameId} feed={feed} />}
          <BallList cue={latest?.seq} key={feed.matchId} matchId={feed.matchId} balls={feed.balls} />
        </div>
      </div>
      <div className={`min-w-0 gap-4 lg:grid ${selected ? "" : "hidden"}`}>
        {!offline && panels.length > 1 && <Navigation active={id} desktop />}
        <Component feed={feed} status={status} />
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {latest && outcome(latest).special && `${latest.wicket?.player ?? latest.striker}, ${outcome(latest).text.replace(/!$/, "")}. ${feed.score.runs} for ${feed.score.wickets}.`}
      </p>
    </div>
  );
}
