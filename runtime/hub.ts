import { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { WebSocketServer } from "ws";
import type { Upgrade } from "./upgrades";

const hub = new WebSocketServer({ noServer: true, maxPayload: 4096 });
let accepted = 0;

function handleUpgrade(
  request: IncomingMessage, socket: Socket, head: Buffer, query: Upgrade["query"],
) {
  hub.handleUpgrade(request, socket, head, (client) => {
    client.on("error", () => client.terminate());
    // Transport probe only. Live feed will subscribe and replay from query.since.
    if (++accepted === 1 || accepted % 25 === 0) {
      console.log(JSON.stringify({
        hub: process.argv[2], pid: process.pid, rss: process.memoryUsage.rss(),
        accepted, replayRequested: query.since > 0,
      }));
    }
    client.close(1000, "probe-" + process.argv[2]);
  });
}

process.on("message", (upgrade: Upgrade, socket: Socket) => {
  if (!socket) return;
  const request = new IncomingMessage(socket);
  request.method = "GET";
  request.url = upgrade.url;
  request.headers = upgrade.headers;
  handleUpgrade(request, socket, upgrade.head, upgrade.query);
});
process.on("disconnect", () => {
  for (const client of hub.clients) client.terminate();
});
process.send?.("ready");
