"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { mergeCommentary, type CommentaryLine } from "@/lib/live-feed";
import type { BallEvent } from "@/lib/contracts";
import { displayCommentary, type CommentaryLanguage } from "@/lib/commentary-display";
import { useAuxiliary } from "./use-auxiliary";

export function useCommentary(matchId: string, latest: number) {
  const [lines, setLines] = useState<Record<number, string>>({});
  const [enabled, setEnabled] = useState<boolean>();
  const [connection, setConnection] = useState(0);
  useAuxiliary(matchId, "commentary", (event) => {
    setLines((current) => mergeCommentary(current, [event]));
    setEnabled(true);
  }, () => setConnection((value) => value + 1));

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/commentary", {
        cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw new Error("Commentary unavailable");
      const history: { lines: CommentaryLine[]; enabled: boolean } = await response.json();
      if (controller.signal.aborted) return;
      setEnabled(history.enabled);
      setLines((current) => mergeCommentary(current, history.lines));
    }
    void refresh().catch(() => {
      if (!controller.signal.aborted) setEnabled(false);
    });
    return () => controller.abort();
  }, [matchId, connection]);

  const delayed = latest > 5 && !Object.keys(lines).some((seq) => Number(seq) > latest - 5);
  const status = enabled === false ? "AI commentary unavailable"
    : enabled && delayed ? "AI commentary delayed" : null;
  return { lines, status };
}

const preference = "krikbuzz.commentaryLanguage";

let unsaved: CommentaryLanguage | undefined;

function readLanguage(): CommentaryLanguage {
  if (unsaved) return unsaved;
  try {
    const saved = localStorage.getItem(preference);
    if (saved === "hi" || saved === "hi-Latn") return saved;
  } catch { /* Storage may be blocked. */ }
  return "en";
}

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(preference, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(preference, notify);
  };
}

function choose(value: string) {
  const next = value === "hi" || value === "hi-Latn" ? value : "en";
  try {
    localStorage.setItem(preference, next);
    unsaved = undefined;
  } catch {
    unsaved = next;
  }
  window.dispatchEvent(new Event(preference));
}

export function useCommentaryLanguage() {
  const language = useSyncExternalStore(subscribe, readLanguage, (): CommentaryLanguage => "en");
  return { language, choose };
}

export function DeliveryText({ ball, language, line }: {
  ball: Pick<BallEvent, "batRuns" | "extras" | "wicket">; language: CommentaryLanguage; line?: string;
}) {
  const { text, ai } = displayCommentary(ball, language, line);
  return (
    <p lang={language} className="mt-0.5 text-base leading-6 text-muted">
      {text}
      {ai && <span className="ml-1.5 text-xs font-semibold text-field">AI</span>}
    </p>
  );
}
