import { expect, test } from "bun:test";
import type { BallEvent } from "../../lib/contracts";
import { opening, reduceBall } from "../../lib/t20";

async function run(flags = ["--full-match"], fault = "") {
  const history: BallEvent[] = [];
  const cursors: number[] = [];
  const initial = flags.includes("--full-match") ? 50 : flags.includes("--100") ? 100 :
    flags.includes("--50") ? 51 : 3;
  const team = { name: "Test", players: Array.from({ length: 11 }, (_, i) => String(i)) };
  function play(gameId: string, count: number) {
    let position = opening;
    for (let i = 0; i < count; i++) {
      const { ball, next } = reduceBall({ home: team, away: team }, position,
        i < 10 ? { dismissal: "bowled" } : { batRuns: 1 });
      history.push({ ...ball, type: "ball", matchId: "demo", gameId,
        seq: 41 + history.length,
        timestamp: new Date(Date.now() - (gameId === "backlog" ||
          (fault === "slow" && gameId === "next") ? 2000 : 0)).toISOString() });
      position = next;
    }
  }
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request, server) {
      const url = new URL(request.url);
      const since = Number(url.searchParams.get("since"));
      switch (url.pathname) {
        case "/api/health":
          return Response.json({ status: "ok" }, { headers: {
            "x-runtime-time": String(Date.now()), "x-runtime-boot": "fixture",
          } });
        case "/api/matches":
          if (history.length) {
            const snapshot = history.at(-1)!;
            const start = history.length;
            play("fresh", 11);
            if (fault === "premature") history.at(-1)!.score.runs = 0;
            play("next", 1);
            const stream = history.slice(start);
            if (fault === "loss") stream.splice(2, 1);
            if (fault === "duplicate") stream.splice(2, 0, stream[2]);
            if (fault === "order") [stream[2], stream[3]] = [stream[3], stream[2]];
            for (const ball of stream) server.publish("demo", JSON.stringify(ball));
            return Response.json({ matches: [snapshot] });
          }
          return Response.json({ matches: [{ matchId: "demo", gameId: "old", seq: 40 }] });
        case "/api/matches/demo/balls":
          if (fault === "history") history[22].striker = "changed";
          if (fault === "duplicate history") history.push(history.at(-1)!);
          return Response.json({ balls: history.filter(ball => ball.seq > since) });
        case "/ws":
          cursors.push(since);
          if (server.upgrade(request, { data: { since },
            headers: { "x-runtime-hub": fault === "one hub" ? "1" : String(1 + cursors.length % 2) } })) return;
      }
      return new Response(null, { status: 404 });
    },
    websocket: {
      data: {} as { since: number },
      open(socket) {
        if (socket.data.since !== 40) {
          for (const ball of history) if (ball.seq > socket.data.since) {
            socket.send(JSON.stringify(fault === "replay" ? { ...ball, bowler: "changed" } : ball));
          }
          return;
        }
        socket.subscribe("demo");
        if (server.subscriberCount("demo") === initial) {
          play("old", 11);
          // A second game is already in the startup backlog by the last upgrade.
          if (initial === 50) play("backlog", 11);
          const stream = history.slice();
          if (fault === "limit") {
            for (let seq = 63; seq <= 681; seq++) stream.push({ ...stream[0], seq });
            for (const ball of stream) ball.gameId = "old";
          }
          for (const ball of stream) server.publish("demo", JSON.stringify(ball));
        }
      },
      message() {},
    },
  });
  const child = Bun.spawn(["node", "--experimental-strip-types", "runtime/probe.ts",
    server.url.origin, ...flags], { stdout: "pipe", stderr: "pipe" });
  const timer = setTimeout(() => child.kill(), 5000);
  try {
    const [code, stdout, stderr] = await Promise.all([child.exited,
      new Response(child.stdout).text(), new Response(child.stderr).text()]);
    return { code, stdout, stderr, cursors };
  } finally {
    clearTimeout(timer);
    await server.stop(true);
  }
}

test("50 live viewers time a fresh game and rollover, then replay across it", async () => {
  const result = await run();
  expect(result.code, result.stderr).toBe(0);
  expect(result.cursors).toEqual([...Array(50).fill(40), 72]);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({ boot: "fixture", hubs: [25, 25], gameId: "fresh",
    baseline: 62, firstSeq: 63, lastSeq: 73, through: 74, gameDeliveries: 11,
    nextGameId: "next", samples: 600, replayed: 2, atOrAbove1s: 0 });
  expect(report.uncertaintyMs).toBe(report.rttMs / 2);
  expect(report.p99Ms).toBeLessThanOrEqual(report.maxMs);
  expect(report.deliveries).toBeUndefined();
}, 7000);

test("short modes still time six deliveries and replay five", async () => {
  for (const clients of [2, 50, 100]) {
    const result = await run(clients === 2 ? [] : ["--" + clients]);
    expect(result.code, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ samples: clients * 6, replayed: 5, baseline: 41, through: 47 });
    expect(report.deliveries).toHaveLength(6);
  }
}, 15000);

for (const [fault, message] of [
  ["loss", "Unexpected delivery"], ["duplicate", "Unexpected delivery"], ["order", "Unexpected delivery"],
  ["history", "History mismatch"], ["replay", "History mismatch"], ["duplicate history", "History mismatch"],
  ["limit", "Delivery limit exceeded"], ["one hub", "Cannot verify both"],
  ["premature", "Invalid rollover"],
  ["slow", "delay at or above 1 s"],
]) {
  test("full match rejects " + fault, async () => {
    const result = await run(undefined, fault);
    expect(result.code, result.stderr).toBe(1);
    expect(result.stderr).toContain(message);
    if (fault === "slow") expect(JSON.parse(result.stdout).atOrAbove1s).toBe(50);
  }, 7000);
}

test("conflicting modes fail before opening sockets", async () => {
  for (const flags of [["--full-match", "--50"], ["--100", "--full-match"],
    ["--full-match", "--sleep"], ["--50", "--100"]]) {
    const result = await run(flags);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Invalid probe flags");
    expect(result.cursors).toEqual([]);
  }
});
