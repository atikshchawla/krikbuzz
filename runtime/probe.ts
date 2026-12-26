import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import WebSocket from "ws";
import type { BallEvent, BallsResponse, LiveEvent, MatchesResponse } from "../lib/contracts";

async function health(origin: URL, wake: boolean) {
  const signal = AbortSignal.timeout(wake ? 90_000 : 10_000);
  do {
    const start = Date.now();
    const response = await fetch(new URL("/api/health", origin), { signal, redirect: "error" });
    const end = Date.now();
    const boot = response.headers.get("x-runtime-boot");
    const clock = Number(response.headers.get("x-runtime-time"));
    if (response.ok && boot && clock && await response.text() === '{"status":"ok"}') {
      return { boot, rttMs: end - start, offsetMs: clock - (start + end) / 2 };
    }
    if (!wake || boot) break;
    await delay(2000);
  } while (!signal.aborted);
  throw new Error("Gateway health or timing headers unavailable");
}

async function read<T>(origin: URL, path: string): Promise<T> {
  const res = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(10_000), redirect: "error",
  });
  if (!res.ok) throw new Error("Match read failed: " + res.status);
  return res.json();
}

function connect(origin: URL, since: number) {
  const url = new URL("/ws?matchId=demo&since=" + since, origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url, { handshakeTimeout: 10_000 });
  const events: { ball: BallEvent; received: number }[] = [];
  let failure: string | undefined;
  let hub = "";
  socket.on("upgrade", (res) => { hub = String(res.headers["x-runtime-hub"] ?? ""); });
  socket.on("error", () => { failure = "WebSocket error"; });
  socket.on("close", () => { failure ??= "WebSocket closed early"; });
  socket.on("message", (data) => {
    const received = Date.now();
    try {
      const ball = JSON.parse(data.toString()) as LiveEvent;
      if (ball.type !== "ball") return;
      const expected = since + events.length + 1;
      if (ball.matchId !== "demo" || ball.seq !== expected) {
        failure ??= "Unexpected delivery, expected demo sequence " + expected;
      }
      events.push({ ball, received });
    } catch {
      failure = "Invalid event JSON";
    }
  });
  return {
    socket, events,
    get hub() { return hub; },
    async through(seq: number) {
      const deadline = Date.now() + 25_000;
      while (!failure && since + events.length < seq) {
        if (Date.now() >= deadline) throw new Error("Timed out waiting for sequence " + seq);
        await delay(15);
      }
      if (failure) throw new Error(failure);
    },
  };
}

async function probe(origin: URL, clients: number, previous?: BallEvent) {
  const start = Date.now();
  const first = await health(origin, true);
  const healthMs = Date.now() - start;
  const clocks = [first, await health(origin, false), await health(origin, false)];
  const { boot, offsetMs, rttMs } = clocks.sort((a, b) => a.rttMs - b.rttMs)[0];
  const { matches } = await read<MatchesResponse>(origin, "/api/matches");
  const demo = matches.find((m) => m.matchId === "demo");
  if (!demo) throw new Error("Missing demo snapshot");
  const since = previous ? previous.seq - 1 : demo.seq;
  const live = Array.from({ length: clients }, () => connect(origin, since));
  const guest = clients === 100 ? undefined : connect(origin, since);
  const initial = guest ? [...live, guest] : live;
  let returning: ReturnType<typeof connect> | undefined;
  try {
    // Exclude startup replay and the first common ball from live timing.
    const baseline = demo.seq + 1;
    await Promise.all(initial.map((viewer) => viewer.through(baseline)));
    if (previous && !isDeepStrictEqual(previous, initial[0].events[0].ball)) {
      throw new Error("Stored ball changed across restart");
    }
    guest?.socket.terminate();
    const through = baseline + 6;
    // At the 100-socket cap, finish live timing before reusing one slot for replay.
    const replaySince = guest ? baseline : through - 5;
    await Promise.all(live.map((viewer) => viewer.through(replaySince + 5)));
    if (!guest) {
      const closed = once(live[0].socket, "close", { signal: AbortSignal.timeout(5000) });
      live[0].socket.close();
      await closed;
    }
    const reconnect = Date.now();
    returning = connect(origin, replaySince);
    await returning.through(replaySince + 5);
    const replayMs = returning.events[4].received - reconnect;
    if (guest) await Promise.all([...live, returning].map((viewer) => viewer.through(through)));
    const { balls } = await read<BallsResponse>(origin, "/api/matches/demo/balls?since=" + since);
    const hubIds = ["1", "2"];
    const hubs = hubIds.map((id) => live.filter((v) => v.hub === id).length);
    if (hubs.includes(0) || hubs[0] + hubs[1] !== clients) {
      throw new Error("Cannot verify both X-Runtime-Hub headers");
    }
    const deliveries = Array.from({ length: through - baseline }, (_, i) => ({
      seq: baseline + i + 1,
      hubs: hubIds.map((hub) => ({ hub, minMs: Infinity, maxMs: -Infinity, atOrAbove1s: 0 })),
    }));
    const delays: number[] = [];
    for (const viewer of [...initial, returning]) {
      for (const { ball, received } of viewer.events) {
        if (!isDeepStrictEqual(ball, balls[ball.seq - since - 1])) {
          throw new Error("History mismatch at sequence " + ball.seq);
        }
        if (viewer !== guest && viewer !== returning && ball.seq > baseline && ball.seq <= through) {
          const ms = received + offsetMs - Date.parse(ball.timestamp);
          if (!Number.isFinite(ms)) throw new Error("Invalid timestamp at sequence " + ball.seq);
          delays.push(ms);
          const stats = deliveries[ball.seq - baseline - 1].hubs[hubIds.indexOf(viewer.hub)];
          stats.minMs = Math.min(stats.minMs, ms);
          stats.maxMs = Math.max(stats.maxMs, ms);
          if (ms >= 1000) stats.atOrAbove1s++;
        }
      }
    }
    delays.sort((a, b) => a - b);
    const percentile = (p: number) => delays[Math.ceil(delays.length * p) - 1];
    console.log(JSON.stringify({
      boot, healthMs, hubs, baseline, through, samples: delays.length, offsetMs, rttMs,
      timing: "pre-write timestamp to receipt, clock-adjusted",
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1),
      replayed: 5, replayMs, replayHub: returning.hub, deliveries,
    }));
    if (percentile(1) >= 1000) throw new Error("Observed timestamp-to-receipt delay at or above 1 s");
    return { boot, last: balls[through - since - 1] };
  } finally {
    for (const viewer of [...live, guest, returning]) viewer?.socket.terminate();
  }
}

async function main() {
  const origin = new URL(process.argv[2]);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash ||
    !(origin.protocol === "https:" || (local && origin.protocol === "http:"))) {
    throw new Error("Expected a public HTTPS or loopback HTTP origin");
  }
  const clients = process.argv.includes("--100") ? 100 : process.argv.includes("--50") ? 50 : 2;
  const initial = await probe(origin, clients);
  if (process.argv.includes("--sleep")) {
    await delay(16 * 60_000);
    const resumed = await probe(origin, clients, initial.last);
    if (resumed.boot === initial.boot) throw new Error("No restart observed");
  }
}

main().catch((error) => {
  console.error("Delivery probe failed.", error.code === "ERR_INVALID_URL" ? "Invalid origin" : error.message);
  process.exitCode = 1;
});
