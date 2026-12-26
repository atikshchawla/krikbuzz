import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import { startHubs } from "../../../runtime/upgrades";

Object.assign(globalThis, { krikbuzzDb: {
  match: {
    findUniqueOrThrow: async () => ({ seq: 1 }),
    findMany: async () => [],
  },
  ball: {
    findMany: async ({ where }: { where: { matchId: string } }) =>
      [{ matchId: where.matchId, seq: 1, innings: 1, timestamp: new Date(0) }],
  },
} });
const server = createServer();
const hubs = startHubs(server);
const sockets: WebSocket[] = [];

async function join(matchId: string) {
  const url = "ws://127.0.0.1:" + (server.address() as AddressInfo).port;
  const ws = new WebSocket(url + "/ws?matchId=" + matchId + "&since=0");
  sockets.push(ws);
  let latest: unknown;
  const balls: number[] = [];
  ws.on("message", data => {
    const event = JSON.parse(data.toString());
    assert.equal(event.matchId, matchId);
    if (event.type === "ball") balls.push(event.seq);
    else latest = event;
  });
  const [response] = await once(ws, "upgrade");
  return {
    ws, balls, hub: response.headers["x-runtime-hub"],
    async expectCount(count: number) {
      const expected = { type: "viewers", matchId, count };
      for (let i = 0; i < 150 && !isDeepStrictEqual(latest, expected); i++) await delay(10);
      assert.deepEqual(latest, expected);
    },
  };
}

try {
  await hubs.ready;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const first = await join("a");
  await first.expectCount(1);
  const second = await join("a");
  assert.notEqual(first.hub, second.hub);
  const third = await join("a");
  const other = await join("b");
  await Promise.all([first.expectCount(3), second.expectCount(3), third.expectCount(3), other.expectCount(1)]);
  third.ws.close();
  await Promise.all([first.expectCount(2), second.expectCount(2)]);
  const failed = hubs.pids()[0]!;
  assert.equal(first.hub, "1");
  process.kill(failed);
  await second.expectCount(1);
  await other.expectCount(1);
  for (let i = 0; i < 300 && (!hubs.pids()[0] || hubs.pids()[0] === failed); i++) await delay(10);
  const replacement = await join("a");
  assert.equal(replacement.hub, "1");
  await Promise.all([replacement.expectCount(2), second.expectCount(2)]);
  replacement.ws.close();
  await second.expectCount(1);
  for (const viewer of [second, replacement, other]) assert.deepEqual(viewer.balls, [1]);
} finally {
  for (const ws of sockets) ws.terminate();
  hubs.stop();
  server.close();
  await hubs.exited;
}
