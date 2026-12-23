import { fork } from "node:child_process";
import { once } from "node:events";
import type { IncomingHttpHeaders, Server } from "node:http";
import { Socket } from "node:net";
import type { LiveQuery } from "../lib/contracts";
import { createFeed, type FeedMessage, type FeedRequest } from "./feed";

export type Upgrade = {
  url: string;
  headers: IncomingHttpHeaders;
  head: Buffer;
  query: LiveQuery;
};

export function startHubs(server: Server) {
  const hubs = [1, 2].map((id) => fork(new URL("./hub.mjs", import.meta.url), [String(id)], {
    serialization: "advanced",
  }));
  const exited = Promise.all(hubs.map((hub) => once(hub, "exit")));
  const feed = createFeed();
  const ready = Promise.all(hubs.map(async (hub) => {
    const [status] = await Promise.race([once(hub, "message"), once(hub, "exit")]);
    if (status !== "ready") throw new Error("Hub failed to start");
    const send = (message: FeedMessage) => {
      if (hub.connected) hub.send(message, (error) => {
        if (error && hub.connected) hub.disconnect();
      });
    };
    hub.on("message", (request: FeedRequest) => void feed.receive(send, request));
    hub.once("disconnect", () => feed.disconnect(send));
  }));
  let cursor = 0;
  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    const url = request.url ?? "";
    if (url.split("?")[0] !== "/ws") return socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    const params = new URLSearchParams(url.slice("/ws?".length));
    const matches = params.getAll("matchId");
    const cursors = params.getAll("since");
    if (!(socket instanceof Socket) || request.method !== "GET" ||
      request.headers.upgrade?.toLowerCase() !== "websocket" ||
      matches.length !== 1 || !matches[0].trim() || cursors.length !== 1 ||
      !/^\d+$/.test(cursors[0]) || !Number.isSafeInteger(Number(cursors[0]))) {
      return socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    }
    const query = { matchId: matches[0], since: Number(cursors[0]) };
    const available = hubs.filter((hub) => hub.connected);
    if (!available.length) return socket.end("HTTP/1.1 503 Unavailable\r\n\r\n");
    const hub = available[cursor++ % available.length];
    const upgrade: Upgrade = { url, headers: request.headers, head, query };
    hub.send(upgrade, socket, (error) => {
      if (error) socket.destroy();
    });
  });
  return {
    ready,
    exited,
    publish: feed.publish,
    stop() {
      feed.stop();
      for (const hub of hubs) if (hub.connected) hub.disconnect();
    },
  };
}
