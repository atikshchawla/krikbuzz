"use client";

import { useEffect, useRef, useState } from "react";
import type { LiveEvent } from "@/lib/contracts";
import { advanceFeed, type Feed } from "@/lib/live-feed";
import { notifyAuxiliary } from "./use-auxiliary";

export function useLiveFeed(initial: Feed) {
  const applied = useRef(initial);
  const [feed, setFeed] = useState(initial);
  const [status, setStatus] = useState("Connecting");

  useEffect(() => {
    let stopped = false;
    let failures = 0;
    let socket: WebSocket;
    let timer: number;

    function connect() {
      const { matchId, seq } = applied.current;
      const url = new URL("/ws", window.location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.search = new URLSearchParams({ matchId, since: String(seq) }).toString();
      const ws = new WebSocket(url);
      socket = ws;

      function retry() {
        if (stopped || socket !== ws) return;
        ws.onclose = ws.onmessage = ws.onopen = null;
        ws.close();
        window.clearTimeout(timer);
        setStatus("Reconnecting");
        const backoff = Math.min(15_000, 500 * 2 ** failures++);
        timer = window.setTimeout(connect, backoff * (0.75 + Math.random() * 0.5));
      }

      // A broken mobile connection can go silent without a close event.
      function armTimeout() {
        window.clearTimeout(timer);
        timer = window.setTimeout(retry, 15_000);
      }

      armTimeout();
      ws.onclose = retry;
      ws.onopen = () => {
        if (stopped) return;
        setStatus("Live");
        armTimeout();
        notifyAuxiliary({ type: "open", matchId });
      };
      ws.onmessage = ({ data }) => {
        if (stopped) return;
        try {
          const event = JSON.parse(data) as LiveEvent;
          if (event.type !== "ball") return notifyAuxiliary(event);
          const next = advanceFeed(applied.current, event);
          if (!next) return retry();
          if (next === applied.current) return;
          applied.current = next;
          setFeed(next);
          failures = 0;
          armTimeout();
        } catch {
          retry();
        }
      };
    }

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      socket.close();
    };
  }, []);

  return { feed, status };
}
