import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request, type IncomingHttpHeaders } from "node:http";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import type { AddressInfo } from "node:net";
import { startHubs } from "./upgrades";
import type { BallEvent } from "../lib/contracts";
import { attachAuxiliary, publishAuxiliary } from "../lib/server/auxiliary";

const loopback = "127.0.0.1";

type Cleanup = () => Promise<void>;

// Each leg has its own connection and transfer framing. Node re-chunks streams.
function forwarded(headers: IncomingHttpHeaders) {
  const copy = { ...headers };
  for (const name of [
    "connection", "keep-alive", "proxy-connection", "transfer-encoding",
    "upgrade", "te", "trailer", "proxy-authorization", "proxy-authenticate",
    ...(headers.connection?.split(",") ?? []),
  ]) delete copy[name.trim().toLowerCase()];
  return copy;
}

export async function startRuntime({ port, host = "0.0.0.0", startSimulator }: {
  port: number;
  host?: string;
  startSimulator?: (publish: (ball: BallEvent) => void) => Promise<Cleanup>;
}) {
  const next = spawn(process.execPath, [
    createRequire(import.meta.url).resolve("next/dist/bin/next"),
    "start", "-H", loopback, "-p", "0",
  ], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
    windowsHide: true,
  });
  const exited = once(next, "exit");
  const server = createServer();
  const boot = crypto.randomUUID();
  const hubs = startHubs(server);
  const detach = attachAuxiliary(hubs.publish);
  next.on("message", (message: { channel?: string; id?: string; event?: Parameters<typeof publishAuxiliary>[0] }) => {
    if (message?.channel === "resources" && typeof message.id === "string" && next.connected) {
      // The child can exit between receiving the query and sending its reply.
      next.send({ channel: "resources", id: message.id, snapshot: hubs.snapshot() }, () => {});
      return;
    }
    if (message?.channel === "auxiliary" && message.event &&
        ["commentary", "summary", "chat", "leaderboard"].includes(message.event.type)) {
      hubs.publish(message.event);
    }
  });
  let stopSimulator: Cleanup | undefined;
  let stopping: Promise<void> | undefined;
  function stop() {
    return stopping ??= shutdown();
  }

  async function shutdown() {
    detach();
    hubs.stop();
    console.log(JSON.stringify({ boot, redisReceipts: hubs.receipts(), ipcCopies: hubs.fallbacks() }));
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    const deadline = setTimeout(() => {
      server.closeAllConnections();
      next.kill("SIGKILL");
    }, 20_000).unref();
    try {
      await Promise.all([closed, stopSimulator?.()]);
    } finally {
      next.kill();
      await Promise.all([exited, hubs.exited]);
      clearTimeout(deadline);
    }
  }

  const timeout = setTimeout(() => next.kill(), 60_000).unref();
  try {
    // Let the OS select a free private port, as in the foundation test harness.
    const output = createInterface({ input: next.stdout! });
    const addressReady = new Promise<URL>((resolve, reject) => {
      output.on("line", (line) => {
        const address = line.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (address) resolve(new URL(address[0]));
      });
      output.once("close", () => reject(new Error("Next.js failed to start")));
    });
    const [upstream] = await Promise.all([addressReady, hubs.ready]);
    const health = await fetch(new URL("/api/health", upstream));
    if (health.status !== 200 || await health.text() !== '{"status":"ok"}') {
      throw new Error("Next.js health check failed");
    }
    clearTimeout(timeout);
    stopSimulator = await startSimulator?.((ball) => {
      const committed = Date.now();
      hubs.publish(ball);
      const writeMs = committed - Date.parse(ball.timestamp);
      const enqueueMs = Date.now() - committed;
      // Log only slow ticks, after enqueueing the committed ball for fanout.
      if (writeMs + enqueueMs >= 500) {
        console.warn(JSON.stringify({ slowDelivery: { boot, seq: ball.seq, writeMs, enqueueMs } }));
      }
    });
    server.on("request", (req, res) => {
      const proxy = request({
        hostname: loopback, port: upstream.port, path: req.url,
        method: req.method, headers: forwarded(req.headers), agent: false,
      }, (response) => {
        if (req.url === "/api/health") {
          res.setHeader("X-Runtime-Boot", boot);
          res.setHeader("X-Runtime-Time", Date.now());
        }
        res.writeHead(response.statusCode ?? 502, forwarded(response.headers));
        response.on("error", () => res.destroy()).pipe(res);
      });
      proxy.on("error", () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502).end();
      });
      res.on("close", () => proxy.destroy());
      req.on("error", () => proxy.destroy());
      req.pipe(proxy);
    });
    server.listen(port, host);
    await once(server, "listening");
    void exited.then(() => {
      if (!stopping) {
        process.exitCode = 1;
        void stop();
      }
    });
    return { port: (server.address() as AddressInfo).port, stop };
  } catch (error) {
    clearTimeout(timeout);
    await stop();
    throw error;
  }
}
