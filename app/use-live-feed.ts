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
    return connectFeed(applied, next => {
      setUpdated(Date.now());
      setFeed(next);
    }, setStatus);
  }, [offline]);

  return { feed, status: offline ? "Offline" : status, updated, offline };
}
