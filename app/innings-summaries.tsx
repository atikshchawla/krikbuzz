"use client";

import { useEffect, useState } from "react";
import type { SummariesResponse, SummaryEvent } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import { useAuxiliary } from "./use-auxiliary";

type History = Pick<SummariesResponse, "gameId" | "previousGameId" | "summaries">;

function distinct(events: SummaryEvent[]) {
  return [...new Map(events.map(event => [event.gameId + "/" + event.innings, event])).values()];
}

export function SummaryList({ summaries, gameId, previousGameId }: History) {
  const ordered = distinct(summaries).filter(event => event.gameId === gameId || event.gameId === previousGameId)
    .sort((a, b) => Number(b.gameId === gameId) - Number(a.gameId === gameId) || b.innings - a.innings);
  return (
    <div aria-live="polite" className="divide-y divide-[#e2ebe7]">
      {ordered.map(({ gameId: id, innings, highlights }, index) => (
        <details key={id + innings} open={index === 0}>
          <summary className="cursor-pointer py-3 text-sm font-bold text-[#07594c] focus-visible:outline-2">
            {id !== gameId && "Previous game · "}{innings === 1 ? "1st innings" : "2nd innings"}
          </summary>
          <ul className="list-disc space-y-1.5 pb-4 pl-5 text-sm leading-5 marker:text-[#007760]">
            {highlights.map(text => <li key={text}>{text}</li>)}
          </ul>
        </details>
      ))}
    </div>
  );
}

export function InningsSummaries({ feed }: { feed: Feed }) {
  const { matchId, gameId, innings, score } = feed;
  const ended = score.wickets === 10 || score.legalBalls === 120 ||
    (score.target !== null && score.runs >= score.target);
  const [history, setHistory] = useState<SummariesResponse>({ gameId, summaries: [], enabled: true });
  const [revision, refresh] = useState(0);
  const reload = () => refresh(value => value + 1);
  useAuxiliary(matchId, "summary", event => {
    if (event.gameId !== gameId && event.gameId !== history.previousGameId) return reload();
    setHistory(current => ({ ...current, enabled: true, summaries: distinct([...current.summaries, event]) }));
  }, reload);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/summaries", {
        cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw new Error("Summaries unavailable");
      const data: SummariesResponse = await response.json();
      if (controller.signal.aborted || data.gameId !== gameId) return;
      setHistory(current => ({ ...data, summaries: distinct([...data.summaries, ...current.summaries]) }));
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setHistory(current => ({ ...current, enabled: false }));
    });
    return () => controller.abort();
  }, [matchId, gameId, innings, ended, revision]);

  const completed = ended ? innings : innings - 1;
  const waiting = history.summaries.filter(event => event.gameId === gameId).length < completed;
  if (!history.summaries.length && !waiting) return null;
  return (
    <section aria-label="Innings summaries" className="bg-white px-4 pt-4 sm:rounded-2xl sm:px-6">
      <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
        Innings summaries
        <span className="rounded bg-[#dff4ea] px-1.5 py-0.5 text-xs font-bold text-[#07594c]">AI</span>
      </h2>
      {waiting && <p role="status" className="py-3 text-sm text-[#49665f]">
        {history.enabled ? "Waiting for the innings summary…" : "AI summaries unavailable."}
      </p>}
      <SummaryList {...history} />
    </section>
  );
}
