"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ComponentType } from "react";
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
import { MatchSounds } from "./match-sounds";
import { InningsSummaries } from "./innings-summaries";
import { Marker, outcome } from "./delivery";
import { BallList } from "./ball-list";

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
          {!offline && (
            <Link href="/history" prefetch={false}
              className="flex min-h-11 items-center justify-between bg-surface px-4 text-sm font-bold text-club hover:bg-wash sm:rounded-2xl sm:px-6">
              Match history <span aria-hidden="true">→</span>
            </Link>
          )}
          {!offline && <WicketAlerts />}
          {!offline && <MatchSounds delivery={latest} />}
          {!offline && <InningsSummaries key={feed.gameId} feed={feed} />}
          <BallList cue={latest?.seq} key={JSON.stringify([feed.matchId, feed.gameId, feed.innings])} feed={feed} />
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
