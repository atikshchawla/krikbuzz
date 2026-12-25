import { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import type { FeedMessage, FeedRequest } from "./feed";
import type { Upgrade } from "./upgrades";

const hub = new WebSocketServer({ noServer: true, maxPayload: 4096 });
const id = process.argv[2];
hub.on("headers", (headers) => headers.push("X-Runtime-Hub: " + id));
console.log(JSON.stringify({ hub: id, pid: process.pid, rss: process.memoryUsage.rss() }));

function request(message: FeedRequest) {
  if (process.connected) process.send?.(message, (error: Error | null) => {
    // The gateway can close IPC concurrently with a viewer leaving.
    if (error && process.connected) process.disconnect();
  });
}

function createRoom(matchId: string) {
  const viewers = new Map<WebSocket, number>();
  const pending = new Set<number>();
  // Retain a bounded live tail during history reads. Anything older can be
  // recovered from storage, including a missed publish just before a tick.
  const tail = new Map<number, string>();
  let head = -1;

  function drain(page?: Map<number, string>) {
    for (const [client, cursor] of viewers) {
      let since = cursor;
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
        viewers.set(client, ++since);
      }
    }
  }

  return {
    join(client: WebSocket, since: number) {
      viewers.set(client, since);
      client.on("close", () => {
        viewers.delete(client);
        if (!viewers.size) {
          rooms.delete(matchId);
          request({ type: "leave", matchId });
        }
      });
      if (viewers.size === 1) request({ type: "watch", matchId });
      drain();
    },
    receive(message: FeedMessage) {
      if (message.type === "unavailable") {
        for (const client of viewers.keys()) client.close(1011, "Feed unavailable");
        return;
      }
      if (message.type === "page") {
        pending.delete(message.balls[0].seq - 1);
        return drain(new Map(message.balls.map((ball) => [ball.seq, JSON.stringify(ball)])));
      }
      if (message.type !== "head" && message.type !== "ball") {
        const data = JSON.stringify(message);
        for (const client of viewers.keys()) {
          if (client.readyState !== WebSocket.OPEN) continue;
          if (client.bufferedAmount > 512 * 1024) client.terminate();
          else client.send(data);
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
    room.join(client, query.since);
  });
}

process.on("message", (message: Upgrade | FeedMessage, socket?: Socket) => {
  if ("type" in message) return rooms.get(message.matchId)?.receive(message);
  if (!socket) return;
  const request = new IncomingMessage(socket);
  request.method = "GET";
  request.url = message.url;
  request.headers = message.headers;
  handleUpgrade(request, socket, message.head, message.query);
});
process.on("disconnect", () => {
  for (const client of hub.clients) client.terminate();
});
process.send?.("ready");
