"use client";

import { useSearchParams } from "next/navigation";
import { type ComponentType, useRef } from "react";
import type { BallEvent } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import layout from "./match-centre.module.css";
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
    <section className="flex flex-wrap items-center justify-between gap-1 border-b border-line bg-surface px-3 py-3 sm:px-6">
      <div className="flex flex-col">
        <h2 className="text-sm font-extrabold min-[350px]:text-base lg:text-lg">Over {balls[0]?.over ?? 1}</h2>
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

function Navigation({ active, desktop = false, openTools }: {
  active: string;
  desktop?: boolean;
  openTools: () => void;
}) {
  const links = desktop ? panels : [{ id: "feed", label: "Feed" }, ...panels];
  return (
    <div className={`${layout.toolbar} ${desktop ? "hidden lg:flex" : "flex lg:hidden"}`}>
      <nav aria-label="Match centre" className={layout.navigation}>
        {links.map(({ id, label }) => (
          <a key={id} href={`?panel=${id}`}
            aria-current={id === active ? "page" : undefined}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
              event.preventDefault();
              if (desktop && event.currentTarget.getBoundingClientRect().top <= 0) {
                window.scrollTo({ top: 0 });
              }
              if (active !== id) window.history.pushState(null, "", event.currentTarget.href);
            }}>
            {id === "predictions" || id === "leaderboard" ? (
              <>
                <span className="sm:hidden">{id === "predictions" ? "Predict" : "Ranks"}</span>
                <span className="hidden sm:inline">{label}</span>
              </>
            ) : label}
          </a>
        ))}
      </nav>
      <button type="button" onClick={openTools} aria-haspopup="dialog" aria-label="Match tools" title="Match tools"
        className="grid size-11 shrink-0 cursor-pointer place-items-center text-club hover:bg-wash">
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M3 7h3m6 0h9M3 17h9m6 0h3" />
          <circle cx="9" cy="7" r="3" /><circle cx="15" cy="17" r="3" />
        </svg>
      </button>
    </div>
  );
}

export function MatchCentre({ initial }: { initial: Feed }) {
  const { feed, status, updated, offline, delivery: latest } = useLiveFeed(initial);
  const tools = useRef<HTMLDialogElement>(null);
  const openTools = () => tools.current?.showModal();
  const requested = useSearchParams().get("panel");
  const selected = offline ? panels[0] : panels.find(({ id }) => id === requested);
  const { Component } = selected ?? panels[0];
  return (
    <div className={layout.centre}>
      {!offline && (
        <>
          <Navigation openTools={openTools} active={selected?.id ?? "feed"} />
          <Navigation openTools={openTools} active={selected?.id ?? panels[0].id} desktop />
          <dialog ref={tools} aria-label="Match tools" className={layout.tools}>
            <div className="flex items-center justify-between px-4 py-1 sm:px-6">
              <h2 className="text-xl font-extrabold tracking-tight">Match tools</h2>
              <button type="button" onClick={() => tools.current?.close()}
                className="min-h-11 cursor-pointer text-sm font-bold text-club">Done</button>
            </div>
            <MatchSounds delivery={latest} />
            <WicketAlerts />
            {/* Close the modal before leaving, including when Back restores this document. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- A retained modal makes the destination inert. */}
            <a href="/history" onClick={() => tools.current?.close()}
              className="flex min-h-12 items-center justify-between px-4 text-sm font-bold text-club hover:bg-wash sm:px-6">
              Match history <span aria-hidden="true">→</span>
            </a>
            <InningsSummaries key={feed.gameId} feed={feed} />
          </dialog>
        </>
      )}
      <div className={layout.play}>
        <Scoreboard feed={feed} status={status} delivery={latest} />
        {offline && (
          <p role="status" className="bg-amber-50 px-4 py-3 text-sm text-amber-950">
            Score may be out of date. {updated && "Last updated " + new Date(updated).toLocaleString()}
          </p>
        )}
        <div className={selected ? "hidden lg:block" : undefined}>
          <Over balls={feed.balls} cue={latest?.seq} />
          <BallList cue={latest?.seq} key={JSON.stringify([feed.matchId, feed.gameId, feed.innings])} feed={feed} />
        </div>
      </div>
      <div className={`${layout.panel} ${Component === Scorecard ? layout.card : ""} ${selected ? "" : "hidden lg:block"}`}>
        <Component feed={feed} status={status} />
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {latest && outcome(latest).special && `${latest.wicket?.player ?? latest.striker}, ${outcome(latest).text.replace(/!$/, "")}. ${feed.score.runs} for ${feed.score.wickets}.`}
      </p>
    </div>
  );
}
