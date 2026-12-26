import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { connect, createServer as createProxy, type Socket, type AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { Redis } from "ioredis";
import WebSocket from "ws";
import { startHubs } from "../../../runtime/upgrades";
import type { BallEvent, LiveEvent } from "../../../lib/contracts";

async function until(check: () => boolean | Promise<boolean>, timeout = 5000) {
  const end = Date.now() + timeout;
  while (!await check()) {
    assert(Date.now() < end, "Timed out: " + check);
    await delay(10);
  }
}

const matchId = "fanout";
const ball = (seq: number) => ({ type: "ball", matchId, seq, innings: 1, timestamp: new Date().toISOString() } as BallEvent);
const history = [ball(1)];
let reading = false;
const release = Promise.withResolvers<void>();
// Exercise the real paginated reader against an in-memory committed history.
Object.assign(globalThis, { krikbuzzDb: {
  match: {
    findUniqueOrThrow: async () => ({ seq: history.length }),
    findMany: async () => [{ id: matchId, seq: history.length }],
  },
  ball: {
    findMany: async ({ where }: { where: { seq: { gt: number; lte: number } } }) => {
      if (where.seq.gt === 13 || (where.seq.gt === 0 && where.seq.lte === 15)) {
        reading = true;
        await release.promise;
        throw new Error("replay interrupted");
      }
      return history.slice(where.seq.gt, where.seq.lte).map(b => ({ ...b, innings: 1, timestamp: new Date(b.timestamp) }));
    },
  },
} });

const port = Number(process.env.REDIS_TEST_PORT);
const redis = new Redis(port, "127.0.0.1");
// Interrupt only the fixture's three connections, never the shared CI service.
const links = new Set<Socket>();
let sent = "";
let receivedBytes = 0;
let down = false;
let frozen = false;
let rejectPublish = false;
const proxy = createProxy(socket => {
  if (down) return socket.destroy();
  const upstream = connect(port, "127.0.0.1");
  links.add(upstream);
  socket.on("data", data => {
    sent += data.toString();
    if (rejectPublish && data.toString().includes("publish")) {
      socket.write("-ERR command allowance exceeded\r\n");
    } else upstream.write(data);
  });
  upstream.on("data", data => { receivedBytes += data.length; });
  upstream.pipe(socket);
  if (frozen) upstream.pause();
  socket.on("error", () => socket.destroy());
  upstream.on("error", () => upstream.destroy());
  socket.on("close", () => upstream.destroy());
  upstream.on("close", () => {
    links.delete(upstream);
    socket.destroy();
  });
});
proxy.listen(0, "127.0.0.1");
await once(proxy, "listening");
process.env.REDIS_URL = "redis://127.0.0.1:" + (proxy.address() as AddressInfo).port;
const server = createServer();
const hubs = startHubs(server);
const sockets: WebSocket[] = [];
async function join(since: number) {
  const url = "ws://127.0.0.1:" + (server.address() as AddressInfo).port;
  const ws = new WebSocket(url + "/ws?matchId=fanout&since=" + since);
  sockets.push(ws);
  const events: LiveEvent[] = [];
  const times: number[] = [];
  ws.on("message", data => {
    const event = JSON.parse(data.toString());
    if (event.type === "viewers") return;
    times.push(Date.now());
    events.push(event);
  });
  const [response] = await once(ws, "upgrade");
  return { events, times, hub: response.headers["x-runtime-hub"], ws };
}

try {
  await hubs.ready;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const subscribed = async () => (await redis.pubsub("NUMSUB", hubs.channel))[1] === 2;
  await until(subscribed);
  await until(() => links.size === 3);
  hubs.publish(history[0]);
  await delay(75);
  assert.equal(sent.match(/\r\nsubscribe\r\n/gi)?.length, 2);
  assert(!sent.includes("publish"));
  const viewers = await Promise.all(Array.from({ length: 50 }, () => join(0)));
  await until(() => viewers.every(v => v.events.length === 1));
  for (const id of ["1", "2"]) assert.equal(viewers.filter(v => v.hub === id).length, 25);

  const extra: LiveEvent[] = [
    { type: "commentary", matchId, ballSeq: 1, text: "Four" },
    { type: "summary", matchId, gameId: "g", innings: 1, highlights: ["A", "B", "C"] },
    { type: "leaderboard", matchId, gameId: "g", standings: [] },
    { type: "chat", matchId, message: {
      id: "c", author: { id: "f", name: "Sam" }, text: "Hi", timestamp: history[0].timestamp,
    } },
  ];
  const second = ball(2);
  history.push(second);
  for (const event of [second, ...extra]) hubs.publish(event);
  await until(() => viewers.every(v => v.events.length >= 6), 1000);
  for (const v of viewers) assert.deepEqual(v.events.slice(1), [second, ...extra]);
  await until(() => hubs.receipts().every(n => n === 1));
  assert.equal(hubs.fallbacks(), 0);
  const start = Date.now();
  // Suppress the third publish and race a duplicate fourth against history.
  history.push(ball(3), ball(4));
  hubs.publish(history[3]);
  hubs.publish(history[3]);
  await until(() => viewers.every(v => v.events.length >= 8), 1000);
  await until(() => hubs.receipts().every(n => n === 2));
  console.log({ gapRepairMs: Date.now() - start, redisReceipts: hubs.receipts() });

  frozen = true;
  for (const link of links) link.pause();
  const delayed = Date.now();
  hubs.publish(extra[0]);
  await until(() => viewers.every(v => v.events.length >= 9), 1000);
  assert.equal(hubs.fallbacks(), 2);
  console.log({ fallbackMs: Date.now() - delayed });
  frozen = false;
  for (const link of links) link.resume();
  await until(() => hubs.receipts().every(n => n === 3));

  down = true;
  for (const link of links) link.destroy();
  await until(async () => (await redis.pubsub("NUMSUB", hubs.channel))[1] === 0);
  history.push(ball(5));
  hubs.publish(history[4]);
  hubs.publish(extra[1]);
  await until(() => viewers.every(v => v.events.length >= 11), 1000);
  // A final commit without any notification must also arrive.
  history.push(ball(6));
  await until(() => viewers.every(v => v.events.length >= 12), 1000);
  down = false;
  await until(subscribed);
  await until(() => links.size === 3);
  hubs.publish(extra[2]);
  await until(() => hubs.receipts().every(n => n === 4));
  await until(() => viewers.every(v => v.events.length >= 13));
  for (const v of viewers) assert.deepEqual(v.events, [
    history[0], second, ...extra, history[2], history[3],
    extra[0], history[4], extra[1], history[5], extra[2],
  ]);

  const delays: number[] = [];
  const before = Buffer.byteLength(sent);
  const beforeReceived = receivedBytes;
  for (let seq = 7; seq <= 12; seq++) {
    const next = ball(seq);
    history.push(next);
    const published = Date.now();
    hubs.publish(next);
    const index = seq + 6;
    await until(() => viewers.every(v => v.events.length > index), 1000);
    for (const viewer of viewers) {
      assert.deepEqual(viewer.events[index], next);
      delays.push(viewer.times[index] - published);
    }
  }
  await until(() => hubs.receipts().every(n => n === 10));
  assert.equal(sent.slice(before).match(/\r\npublish\r\n/gi)?.length, 6);
  delays.sort((a, b) => a - b);
  assert.equal(delays.length, 300);
  assert(delays[299] < 1000);
  console.log({
    samples: delays.length, p50Ms: delays[149], p95Ms: delays[284], maxMs: delays[299],
    sentBytes: Buffer.byteLength(sent) - before, receivedBytes: receivedBytes - beforeReceived,
  });

  const [old, survivor] = hubs.pids();
  assert(old && survivor && old !== survivor);
  process.kill(old);
  await until(() => !hubs.pids()[0]);
  history.push(ball(13));
  hubs.publish(history[12]);
  await until(() => viewers.filter(v => v.hub === "2").every(v => v.events.length === 20));
  await until(() => !!hubs.pids()[0] && hubs.pids()[0] !== old);
  assert.equal(hubs.pids()[1], survivor);
  await until(subscribed);
  const replacement = await join(12);
  assert.equal(replacement.hub, "1");
  await until(() => replacement.events.length === 1);
  hubs.publish(extra[3]);
  await until(() => replacement.events.length === 2);
  assert.deepEqual(replacement.events, [history[12], extra[3]]);
  await until(() => hubs.receipts()[0] === 11 && hubs.receipts()[1] === 12);
  // A quota rejection should put subsequent traffic on IPC without retrying every tick.
  const boundary = sent.length;
  rejectPublish = true;
  hubs.publish(extra[0]);
  await until(() => replacement.events.length === 3);
  hubs.publish(extra[1]);
  await until(() => replacement.events.length === 4);
  assert.deepEqual(replacement.events.slice(2), extra.slice(0, 2));
  assert.equal(sent.slice(boundary).match(/\r\npublish\r\n/gi)?.length, 1);
  // Rejoin both hubs during Redis cooldown. Hold gap repair until the
  // delayed live copy has already filled the hole on every connection.
  const storm = await Promise.all(Array.from({ length: 50 }, () => join(8)));
  assert.equal(new Set(storm.map(v => v.hub)).size, 2);
  await until(() => storm.every(v => v.events.length >= 5));
  history.push(ball(14), ball(15));
  hubs.publish(history[14]);
  hubs.publish(history[14]);
  await until(() => reading);
  hubs.publish(history[13]);
  await until(() => storm.every(v => v.events.length >= 7));
  // Neither hub has ball 1 in its live tail. These viewers still need storage.
  const blocked = await Promise.all([join(0), join(0)]);
  const closed = blocked.map(v => once(v.ws, "close"));
  release.resolve();
  for (const [code] of await Promise.all(closed)) assert.equal(code, 1011);
  history.push(ball(16));
  hubs.publish(history[15]);
  await until(() => storm.every(v => v.events.length >= 8 || v.ws.readyState !== WebSocket.OPEN));
  for (const v of storm) assert.deepEqual(v.events, history.slice(8));
  // Exercise an IPC burst larger than a stream high-water mark, followed by
  // a non-chat frame in the same serial and a final standalone message.
  const burst: LiveEvent[] = Array.from({ length: 256 }, (_, i) => ({
    type: "chat", matchId, message: {
      id: String(i), author: { id: "f", name: "Sam" }, text: "Four! ".repeat(25), timestamp: second.timestamp,
    },
  }));
  for (const event of [...burst, extra[0]]) hubs.publish(event);
  await Promise.resolve();
  hubs.publish(extra[1]);
  await until(() => storm.every(v => v.events.length >= 8 + burst.length + 2));
  for (const v of storm) assert.deepEqual(v.events.slice(8), [...burst, extra[0], extra[1]]);
  console.log({ redisReceipts: hubs.receipts(), fallbackCopies: hubs.fallbacks() });
} finally {
  for (const ws of sockets) ws.terminate();
  hubs.stop();
  server.close();
  redis.disconnect();
  proxy.close();
  await hubs.exited;
}
