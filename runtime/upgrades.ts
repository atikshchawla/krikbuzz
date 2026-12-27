import { fork } from "node:child_process";
import type { IncomingHttpHeaders, Server } from "node:http";
import { Socket } from "node:net";
import type { LiveEvent, LiveQuery } from "../lib/contracts";
import { createFanout, type Batch, type Receipt } from "./fanout";
import { createFeed, type FeedMessage, type FeedRequest } from "./feed";

export type Upgrade = {
  url: string;
  headers: IncomingHttpHeaders;
  head: Buffer;
  query: LiveQuery;
};

export function startHubs(server: Server) {
  const feed = createFeed();
  const fanout = createFanout();
  let stopping = false;

  function supervise(id: number) {
    const ready = Promise.withResolvers<void>();
    const exited = Promise.withResolvers<void>();
    let current: ReturnType<typeof fork> | undefined;
    let restart: NodeJS.Timeout | undefined;
    let receipts = 0;
    function launch() {
      const hub = fork(new URL("./hub.mjs", import.meta.url),
        [String(id), fanout.channel, String(fanout.serial)], { serialization: "advanced" });
      function send(message: FeedMessage | Batch) {
        if (hub.connected) hub.send(message, (error) => {
          if (error && hub.connected) hub.disconnect();
        });
      }
      const subscription = fanout.attach(send);
      hub.on("message", (request: FeedRequest | Receipt | "ready") => {
        if (request === "ready") {
          current = hub;
          ready.resolve();
        } else if (request.type === "receipt") {
          receipts++;
          subscription.acknowledge(request.serial);
        } else void feed.receive(send, request);
      });
      hub.once("disconnect", () => {
        current = undefined;
        feed.disconnect(send);
        subscription.detach();
      });
      function onExit() {
        // A failed first boot must reject startup instead of leaving it pending.
        ready.reject(new Error("Hub failed to start"));
        if (stopping) exited.resolve();
        else restart = setTimeout(() => {
          restart = undefined;
          child = launch();
        }, 500);
      }
      hub.once("exit", onExit);
      hub.on("error", () => {
        if (hub.pid) hub.kill();
        else {
          subscription.detach();
          onExit();
        }
      });
      return hub;
    }
    let child = launch();
    return {
      ready: ready.promise, exited: exited.promise,
      get current() { return current; },
      get receipts() { return receipts; },
      stop() {
        if (restart) {
          clearTimeout(restart);
          exited.resolve();
        } else if (child.connected) child.disconnect();
      },
    };
  }
  const slots = [1, 2].map(supervise);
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
    const available = slots.flatMap(({ current }) => current?.connected ? [current] : []);
    if (!available.length) return socket.end("HTTP/1.1 503 Unavailable\r\n\r\n");
    const hub = available[cursor++ % available.length];
    const upgrade: Upgrade = { url, headers: request.headers, head, query };
    hub.send(upgrade, socket, (error) => {
      if (error) socket.destroy();
    });
  });
  return {
    ready: Promise.all(slots.map(slot => slot.ready)),
    exited: Promise.all(slots.map(slot => slot.exited)),
    channel: fanout.channel,
    fallbacks: fanout.fallbacks,
    snapshot: fanout.snapshot,
    receipts: () => slots.map(slot => slot.receipts),
    pids: () => slots.map(slot => slot.current?.pid),
    publish(event: LiveEvent) {
      if (feed.watched(event.matchId)) fanout.publish(event);
    },
    stop() {
      stopping = true;
      feed.stop();
      fanout.stop();
      for (const slot of slots) slot.stop();
    },
  };
}
