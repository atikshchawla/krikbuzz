import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { Redis } from "ioredis";
import WebSocket from "ws";
import type { BallEvent, LiveEvent } from "../../lib/contracts";
import type { Outcome } from "../../lib/t20";
import { createGenerator } from "../../lib/server/ai";
import { commentaryStats, runCommentary } from "../../lib/server/commentary";
import { getDb } from "../../lib/server/db/client";
import { readBalls, readMatch } from "../../lib/server/db/match";
import { deliver } from "../../lib/server/simulator";
import { readSummaries, runSummary } from "../../lib/server/summary";
import { startHubs } from "../../runtime/upgrades";

const port = Number(process.env.REDIS_TEST_PORT);
assert(Number.isInteger(port) && port > 0 && port <= 65535, "Set REDIS_TEST_PORT for disposable Redis");
assert.match(process.env.DATABASE_URL ?? "", /^mongodb:\/\/127\.0\.0\.1:\d+\/krikbuzz_test\?/);
assert.equal(process.env.DATABASE_URL, process.env.LOCAL_TEST_DATABASE_URL);
process.env.REDIS_URL = "redis://127.0.0.1:" + port;
const matchId = "demo";
const db = getDb();
const server = createServer();
const redis = new Redis(port, "127.0.0.1", { maxRetriesPerRequest: 1 });
const hubs = startHubs(server);
const sockets: WebSocket[] = [];
const stress = process.argv.includes("--stress");

async function until(check: () => boolean | Promise<boolean>) {
  const deadline = performance.now() + 5000;
  while (!await check()) {
    assert(performance.now() < deadline, "Timed out: " + check);
    await delay(10);
  }
}

function logViewer() {
  return { balls: [] as BallEvent[], times: [] as number[], routes: [] as string[],
    chat: [] as string[], preWrite: [] as number[] };
}

async function join(since: number, log = logViewer(), replayThrough = since) {
  const address = server.address();
  assert(address && typeof address !== "string");
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws?matchId=${matchId}&since=${since}`);
  sockets.push(ws);
  let hub = "";
  ws.on("upgrade", response => { hub = String(response.headers["x-runtime-hub"]); });
  ws.on("message", (data, binary) => {
    const received = performance.now();
    assert(!binary);
    const event: LiveEvent = JSON.parse(data.toString());
    if (event.type === "chat") log.chat.push(event.message.id);
    if (event.type === "ball") {
      log.routes.push(event.seq <= replayThrough ? "replay" : hub);
      log.preWrite.push(performance.timeOrigin + received - Date.parse(event.timestamp));
      log.times.push(received);
      log.balls.push(event);
    }
  });
  await once(ws, "upgrade", { signal: AbortSignal.timeout(5000) });
  return { ...log, hub, ws };
}

function distribution(values: number[]) {
  values.sort((a, b) => a - b);
  const rank = (p: number) => Number(values[Math.ceil(p * values.length) - 1].toFixed(3));
  return { p50: rank(.5), p95: rank(.95), max: rank(1) };
}

// One 429 opens the shared circuit. Only the provider and worker clock are simulated.
let now = Date.now();
let calls = 0;
const clock = () => now;
const generate = createGenerator(db, { account: "fixture", token: "dummy" }, async (_, options) => {
  if (++calls === 1) return new Response(null, { status: 429 });
  const prompt = JSON.parse(String(options.body)).messages[1].content;
  const response = prompt.startsWith("[")
    ? JSON.stringify(JSON.parse(prompt).map(({ id, alternatives }: { id: number; alternatives: string[] }) =>
      ({ id, text: alternatives[0] })))
    : "1,2,3";
  return Response.json({ success: true, result: { response } });
}, clock);

async function evaluate() {
  await hubs.ready;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  await until(async () => (await redis.pubsub("NUMSUB", hubs.channel))[1] === 2);
  const count = stress ? 120 : 50;
  const viewers = await Promise.all(Array.from({ length: count }, () => join(0)));
  const split = ["1", "2"].map(id => viewers.filter(v => v.hub === id).length);
  assert.deepEqual(split, [count / 2, count / 2]);
  const chat: string[] = [];
  let restartAt = 0;
  let old: number | undefined;
  const departing = await join(0);
  const original = (await readMatch(db, matchId)).game.id;
  const starts: number[] = [];
  const returns: number[] = [];
  const lines: number[] = [];
  const commentary = () => runCommentary(db, event => lines.push(event.ballSeq), generate, clock);
  const summary = () => runSummary(db, () => {}, generate, clock);
  const play = async (outcome: Outcome, innings: number, runs: number, wickets: number, legalBalls: number) => {
    starts.push(performance.now());
    const ball = await deliver(db, matchId, "evaluation", outcome);
    returns.push(performance.now());
    assert(ball);
    if (stress && ball.seq % 8 === 0) {
      for (let i = 0; i < 32; i++) {
        const id = ball.seq + "-" + i;
        chat.push(id);
        hubs.publish({ type: "chat", matchId, message: {
          id, timestamp: ball.timestamp, author: { id: String(i), name: "Fan" }, text: "Four! ".repeat(25),
        } });
        // Alternate one shared batch with independent publishes, like IPC
        // from separate chat requests. The latter exhaust the Redis budget.
        if (ball.seq % 16 === 0) await Promise.resolve();
      }
    }
    hubs.publish(ball);
    const { snapshot } = await readMatch(db, matchId);
    assert.equal(ball.seq, starts.length);
    assert.equal(snapshot.seq, ball.seq);
    assert.equal(snapshot.gameId, ball.gameId);
    assert.equal(snapshot.innings, innings);
    assert.equal(ball.innings, innings);
    assert.deepEqual(snapshot.score, { runs, wickets, legalBalls, target: innings === 1 ? null : 121 });
    assert.deepEqual(ball.score, snapshot.score);
    if (stress && ball.seq === 121) {
      await until(() => viewers.every(v => v.balls.length === 121));
      old = hubs.pids()[0];
      assert(old);
      restartAt = performance.now();
      process.kill(old);
      await until(() => !hubs.pids()[0]);
    }
    if (stress && ball.seq === 126) {
      await until(() => !!hubs.pids()[0] && hubs.pids()[0] !== old);
      await until(async () => (await redis.pubsub("NUMSUB", hubs.channel))[1] === 2);
      const reconnectAt = performance.now();
      await Promise.all(viewers.map(async (v, i) => {
        if (v.hub !== "1") return;
        assert.equal(v.ws.readyState, WebSocket.CLOSED);
        viewers[i] = await join(v.balls.length, v, ball.seq);
      }));
      await until(() => viewers.every(v => v.balls.length === ball.seq));
      const caughtUp = performance.now();
      console.log(JSON.stringify({ restartToCatchupMs: caughtUp - restartAt,
        reconnectToCatchupMs: caughtUp - reconnectAt, reconnected: split[0] }));
    }
    return ball;
  };

  // Both sides score one wide, one wicket and 119 singles. No waits for viewers between writes.
  for (const innings of [1, 2]) {
    await play({ wides: 1 }, innings, 1, 0, 0);
    if (innings === 1) {
      await until(() => departing.balls.length === 1);
      departing.ws.close();
      await once(departing.ws, "close");
      now = Date.now() + 100;
      await commentary();
      assert.equal(calls, 1);
    }
    for (let legal = 1; legal <= 120; legal++) {
      await play(legal === 1 ? { dismissal: "bowled" } : { batRuns: 1 }, innings, legal, 1, legal);
    }
    if (innings === 1) {
      now = Date.now() + 100;
      await summary();
      assert.equal(calls, 1);
      assert.equal(await db.job.count({ where: { kind: "summary", attempts: 1 } }), 1);
      assert.equal(await db.summary.count(), 0);
    }
  }
  assert.equal((await readMatch(db, matchId)).game.result, "Tie");
  const replay = await join(departing.balls[0].seq);
  assert.notEqual(replay.hub, departing.hub);
  const reset = await play({}, 1, 0, 0, 1);
  assert.notEqual(reset.gameId, original);
  const across = await join(reset.seq - 2);
  await play({ batRuns: 4 }, 1, 4, 0, 2);
  const history = await readBalls(db, matchId, 0, starts.length);
  assert.equal(history.length, 244);
  assert(history.slice(0, 242).every(b => b.gameId === original));
  assert(history.slice(242).every(b => b.gameId === reset.gameId));
  await until(() => viewers.every(v => v.balls.length >= history.length) &&
    replay.balls.length >= history.length - 1 && across.balls.length >= 3);
  if (!stress) await until(() => hubs.receipts().every(n => n === history.length));
  else assert(hubs.receipts().every(n => n >= 256));
  await delay(500); // Include a head poll and any late duplicates.
  assert.deepEqual(replay.balls, history.slice(1));
  assert.deepEqual(departing.balls, history.slice(0, 1));
  assert.deepEqual(across.balls, history.slice(-3));
  assert.equal(hubs.fallbacks(), 0);
  const samples = viewers.flatMap(v => v.times.map((t, i) => ({
    route: v.routes[i], elapsed: t - returns[i], upper: t - starts[i], preWrite: v.preWrite[i],
    seq: i + 1,
  })));
  const live = samples.filter(s => s.route !== "replay");
  assert.equal(samples.length - live.length, stress ? 300 : 0);
  const elapsed = live.map(s => s.elapsed);
  const upper = live.map(s => s.upper);
  if (stress) {
    for (const hub of ["1", "2"]) {
      const rows = live.filter(s => s.route === hub);
      console.log(JSON.stringify({ hub, samples: rows.length,
        batchedMs: distribution(rows.filter(s => s.seq % 16 === 8).map(s => s.elapsed)),
        separateMs: distribution(rows.filter(s => s.seq % 16 === 0).map(s => s.elapsed)),
        quietMs: distribution(rows.filter(s => s.seq % 8 !== 0).map(s => s.elapsed)) }));
    }
  }
  let lost = 0, duplicates = 0, outOfOrder = 0;
  for (const v of viewers) {
    const seen = new Set<number>();
    let high = 0;
    for (const { seq } of v.balls) {
      if (seen.has(seq)) duplicates++;
      else if (seq < high) outOfOrder++;
      high = Math.max(high, seq);
      seen.add(seq);
    }
    lost += history.filter(b => !seen.has(b.seq)).length;
  }
  console.log(JSON.stringify({ split, redisReceipts: hubs.receipts(), fallbackCopies: hubs.fallbacks(),
    samples: elapsed.length, lost, duplicates, outOfOrder }));
  for (const v of viewers) {
    assert.equal(v.ws.readyState, WebSocket.OPEN);
    assert.deepEqual(v.chat, chat);
    assert.deepEqual(v.balls, history);
  }
  console.log(JSON.stringify({
    preWriteToReceiptMs: distribution(live.map(s => s.preWrite)),
    returnToReceiptMs: distribution(elapsed), startToReceiptMs: distribution(upper),
    replay: [replay.balls.length, across.balls.length],
  }));
  assert(Math.max(...upper) < 1000);

  assert.equal((await commentaryStats(db)).missing, history.length);
  now = Date.now() + 61_000;
  for (let i = 0; i < 25 && lines.length < history.length; i++) await commentary();
  await summary();
  await summary();
  assert.deepEqual(lines.sort((a, b) => a - b), history.map(b => b.seq));
  assert.equal(await db.commentary.count(), history.length);
  assert.equal((await commentaryStats(db)).missing, 0);
  const saved = await readSummaries(db, matchId);
  assert.deepEqual(saved?.summaries.map(s => [s.gameId, s.innings, s.highlights.length]),
    [[original, 2, 3], [original, 1, 3]]);
  console.log(JSON.stringify({ providerCalls: calls, commentary: lines.length,
    highlightsByInnings: saved?.summaries.map(s => s.highlights.length) }));
}

try {
  await evaluate();
} finally {
  for (const ws of sockets) ws.terminate();
  hubs.stop();
  redis.disconnect();
  server.close();
  await hubs.exited;
  await db.$disconnect();
}
