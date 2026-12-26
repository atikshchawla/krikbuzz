import { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import type { FeedMessage, FeedRequest } from "./feed";
import { subscribe, type Batch, type Receipt } from "./fanout";
import type { Upgrade } from "./upgrades";

const hub = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const id = process.argv[2];
hub.on("headers", (headers) => headers.push("X-Runtime-Hub: " + id));
console.log(JSON.stringify({ hub: id, pid: process.pid, rss: process.memoryUsage.rss() }));

function request(message: FeedRequest | Receipt) {
  if (process.connected) process.send?.(message, (error: Error | null) => {
    // The gateway can close IPC concurrently with a viewer leaving.
    if (error && process.connected) process.disconnect();
  });
}

function createRoom(matchId: string) {
  const viewers = new Map<WebSocket, { since: number; socket: Socket }>();
  const pending = new Set<number>();
  // Retain a bounded live tail during history reads. Anything older can be
  // recovered from storage, including a missed publish just before a tick.
  const tail = new Map<number, string>();
  let head = -1;

  // Chat requests can arrive in separate Redis or IPC batches in one turn.
  // Combine only socket writes, never frames. Flush before any other event.
  const corked = new Set<Socket>();
  let scheduled: NodeJS.Immediate | undefined;
  function flushChat() {
    clearImmediate(scheduled);
    scheduled = undefined;
    for (const socket of corked) socket.uncork();
    corked.clear();
  }

  function drain(page?: Map<number, string>) {
    for (const [client, viewer] of viewers) {
      let { since } = viewer;
      while (client.readyState === WebSocket.OPEN && since < head) {
        const data = page?.get(since + 1) ?? tail.get(since + 1);
        if (!data) {
          if (!pending.has(since)) {
            pending.add(since);
            request({ type: "read", matchId, since, through: Math.min(head, since + 128) });
          }
          break;
        }
        if (client.bufferedAmount > 512 * 1024) {
          client.terminate();
          break;
        }
        client.send(data);
        viewer.since = ++since;
      }
    }
  }

  return {
    join(client: WebSocket, socket: Socket, since: number) {
      viewers.set(client, { socket, since });
      client.on("close", () => {
        viewers.delete(client);
        if (!viewers.size) {
          rooms.delete(matchId);
          request({ type: "leave", matchId });
        } else request({ type: "size", matchId, count: viewers.size });
      });
      if (viewers.size === 1) request({ type: "watch", matchId });
      else request({ type: "size", matchId, count: viewers.size });
      drain();
    },
    receive(message: FeedMessage) {
      if (message.type !== "chat" && scheduled) flushChat();
      if (message.type === "unavailable") {
        // The live tail may already have overtaken a failed replay.
        if (message.since !== undefined) pending.delete(message.since);
        for (const [client, viewer] of viewers) {
          if (message.since === undefined || viewer.since === message.since) {
            client.close(1011, "Feed unavailable");
          }
        }
        return;
      }
      if (message.type === "page") {
        pending.delete(message.balls[0].seq - 1);
        return drain(new Map(message.balls.map((ball) => [ball.seq, JSON.stringify(ball)])));
      }
      if (message.type !== "head" && message.type !== "ball") {
        const data = JSON.stringify(message);
        for (const [client, { socket }] of viewers) {
          if (client.readyState !== WebSocket.OPEN) continue;
          if (client.bufferedAmount > 512 * 1024) {
            client.terminate();
            continue;
          }
          if (message.type === "chat" && !socket.writableLength && !corked.has(socket)) {
            scheduled ??= setImmediate(flushChat);
            socket.cork();
            corked.add(socket);
          }
          client.send(data);
          if (socket.writableNeedDrain && corked.delete(socket)) socket.uncork();
        }
        return;
      }
      if (message.type === "ball") {
        tail.set(message.seq, JSON.stringify(message));
        if (tail.size > 128) tail.delete(tail.keys().next().value!);
      }
      head = Math.max(head, message.seq);
      drain();
    },
  };
}

const rooms = new Map<string, ReturnType<typeof createRoom>>();

function handleUpgrade(
  request: IncomingMessage, socket: Socket, head: Buffer, query: Upgrade["query"],
) {
  hub.handleUpgrade(request, socket, head, (client) => {
    client.on("error", () => client.terminate());
    const room = rooms.get(query.matchId) ?? createRoom(query.matchId);
    rooms.set(query.matchId, room);
    room.join(client, socket, query.since);
  });
}

// Redis and IPC may race. Sequence batches separately from durable ball cursors.
let applied = Number(process.argv[4]);
const waiting = new Map<number, Batch>();
function accept(batch: Batch) {
  if (batch.serial <= applied) return;
  waiting.set(batch.serial, batch);
  while (waiting.has(applied + 1)) {
    const next = waiting.get(++applied)!;
    waiting.delete(applied);
    for (const event of next.events) rooms.get(event.matchId)?.receive(event);
  }
}
const unsubscribe = subscribe(process.argv[3], (batch) => {
  request({ type: "receipt", serial: batch.serial });
  accept(batch);
});

process.on("message", (message: Upgrade | FeedMessage | Batch, socket?: Socket) => {
  if ("type" in message && message.type === "batch") return accept(message);
  if ("type" in message) return rooms.get(message.matchId)?.receive(message);
  if (!socket) return;
  const request = new IncomingMessage(socket);
  request.method = "GET";
  request.url = message.url;
  request.headers = message.headers;
  handleUpgrade(request, socket, message.head, message.query);
});
process.on("disconnect", () => {
  unsubscribe();
  for (const client of hub.clients) client.terminate();
});
process.send?.("ready");
