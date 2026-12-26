import type { LiveEvent } from "@/lib/contracts";
import { advanceFeed, type Feed } from "@/lib/live-feed";
import { notifyAuxiliary } from "./use-auxiliary";

type Browser = {
  now?: () => number;
  location: { href: string };
  open(url: URL): WebSocket;
  setTimeout(callback: () => void, delay: number): number;
  clearTimeout(timer: number): void;
};

export function connectFeed(
  applied: { current: Feed }, setFeed: (feed: Feed, live: boolean) => void,
  setStatus: (status: string) => void,
  browser: Browser = {
    location: window.location, open: url => new WebSocket(url),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: id => window.clearTimeout(id),
  },
) {
  let stopped = false;
  let failures = 0;
  let socket: WebSocket | undefined;
  let timer: number;

  function retire() {
    const ws = socket;
    socket = undefined;
    browser.clearTimeout(timer);
    if (!ws) return;
    ws.onclose = ws.onerror = ws.onmessage = ws.onopen = null;
    ws.close();
  }

  function connect() {
    if (stopped || socket) return;
    const { matchId, seq } = applied.current;
    const url = new URL("/ws", browser.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.search = new URLSearchParams({ matchId, since: String(seq) }).toString();
    const ws = browser.open(url);
    const now = browser.now ?? Date.now;
    let openedAt = Infinity;
    socket = ws;

    function retry() {
      if (stopped || socket !== ws) return;
      retire();
      setStatus("Reconnecting");
      const backoff = Math.min(15_000, 500 * 2 ** failures++);
      timer = browser.setTimeout(connect, backoff * (0.75 + Math.random() * 0.5));
    }

    // A broken mobile connection can go silent without a close event.
    function armTimeout() {
      browser.clearTimeout(timer);
      timer = browser.setTimeout(retry, 15_000);
    }

    armTimeout();
    ws.onerror = ws.onclose = retry;
    ws.onopen = () => {
      if (stopped || socket !== ws) return;
      openedAt = now();
      setStatus("Live");
      armTimeout();
      notifyAuxiliary({ type: "open", matchId });
    };
    ws.onmessage = ({ data }) => {
      if (stopped || socket !== ws) return;
      try {
        const event = JSON.parse(data) as LiveEvent;
        if (event.type !== "ball") return notifyAuxiliary(event);
        const next = advanceFeed(applied.current, event);
        if (!next) return retry();
        if (next === applied.current) return;
        applied.current = next;
        // Replay uses the same wire format. Fail quiet on clock skew or late delivery.
        const playedAt = Date.parse(event.timestamp);
        const age = now() - playedAt;
        setFeed(next, playedAt > openedAt && age >= 0 && age < 2000);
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
    retire();
    setStatus("Reconnecting");
  };
}
