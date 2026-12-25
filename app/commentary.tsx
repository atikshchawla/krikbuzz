"use client";

import { useEffect, useState } from "react";
import { mergeCommentary, type CommentaryLine } from "@/lib/live-feed";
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

export function DeliveryText({ outcome, line }: { outcome: string; line?: string }) {
  return (
    <p className="mt-0.5 text-sm text-[#49665f]">
      {line ?? outcome}
      {line && <span className="ml-1.5 text-xs font-semibold text-[#007760]">AI</span>}
    </p>
  );
}
