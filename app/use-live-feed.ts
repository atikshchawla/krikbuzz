"use client";

import { useEffect, useRef, useState } from "react";
import type { Feed } from "@/lib/live-feed";
import { saveScorecard } from "@/lib/offline";
import { useOffline } from "./use-offline";
import { connectFeed } from "./live-connection";

export function useLiveFeed(initial: Feed) {
  const applied = useRef(initial);
  const [feed, setFeed] = useState(initial);
  const offline = useOffline();
  const [updated, setUpdated] = useState(Date.now);
  const [status, setStatus] = useState("Connecting");
  const [cue, setCue] = useState<number>();

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // Live scores still work where workers are unavailable.
      });
    }
  }, []);

  useEffect(() => {
    try {
      saveScorecard(feed, updated, window.localStorage);
    } catch {
      // Storage is optional in private browsing and may be full.
    }
  }, [feed, updated]);

  useEffect(() => {
    if (offline) return;
    let expiry: number | undefined;
    function clearCue() {
      window.clearTimeout(expiry);
      setCue(undefined);
    }
    document.addEventListener("visibilitychange", clearCue);
    const disconnect = connectFeed(applied, (next, live) => {
      setUpdated(Date.now());
      setFeed(next);
      clearCue();
      if (live) {
        setCue(next.seq);
        expiry = window.setTimeout(clearCue, 1800);
      }
    }, value => {
      clearCue();
      setStatus(value);
    });
    return () => {
      document.removeEventListener("visibilitychange", clearCue);
      disconnect();
    };
  }, [offline]);

  const delivery = !offline && cue === feed.seq ? feed.balls[0] : undefined;
  return { feed, status: offline ? "Offline" : status, updated, offline, delivery };
}
