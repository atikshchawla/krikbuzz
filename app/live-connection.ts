import type { LiveEvent } from "@/lib/contracts";
import { advanceFeed, type Feed } from "@/lib/live-feed";
import { notifyAuxiliary } from "./use-auxiliary";

type Browser = {
  now?: () => number;
  health?: (signal: AbortSignal) => Promise<Response>;
  visibility?: EventTarget & { hidden: boolean };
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
    visibility: document,
    health: signal => fetch("/api/health", { cache: "no-store", redirect: "error", signal }),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: id => window.clearTimeout(id),
  },
) {
  let stopped = false;
  let failures = 0;
  let socket: WebSocket | undefined;
  let timer: number;
  let stopTiming: (() => void) | undefined;

  function retire() {
    stopTiming?.();
    stopTiming = undefined;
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
    const now = browser.now ?? (() => performance.now());
    let sample: { stamp: number; start: number; end: number } | undefined;
    let pending: AbortController | undefined;
    socket = ws;

    function resetTiming() {
      pending?.abort();
      sample = undefined;
    }

    async function synchronize() {
      resetTiming();
      if (!browser.health || browser.visibility?.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const start = now();
      try {
        const response = await browser.health(controller.signal);
        const end = now();
        const stamp = Number(response.headers.get("X-Runtime-Time"));
        if (!controller.signal.aborted && response.ok && Number.isSafeInteger(stamp) &&
            stamp > 0 && end - start <= 1000) {
          sample = { stamp, start, end };
        }
      } catch {
        // Timing is optional. Scores and socket recovery never wait for health.
      }
    }

    function fresh(timestamp: string) {
      if (!sample || browser.visibility?.hidden) return false;
      const { stamp, start, end } = sample;
      const played = Date.parse(timestamp);
      // The runtime stamped health after open/return, between start and end.
      // Accept only if the entire possible age interval is in [0, 2s).
      const elapsed = now() - end;
      const youngest = stamp + elapsed - played;
      return played > stamp && youngest >= 0 && youngest + (end - start) < 2000;
    }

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
      browser.visibility?.addEventListener("visibilitychange", synchronize);
      stopTiming = () => {
        browser.visibility?.removeEventListener("visibilitychange", synchronize);
        resetTiming();
      };
      void synchronize();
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
        setFeed(next, fresh(event.timestamp));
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
