import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import type { AddressInfo } from "node:net";
import { startHubs } from "./upgrades";

const loopback = "127.0.0.1";

type Cleanup = () => Promise<void>;

export async function startRuntime({ port, host = "0.0.0.0", startSimulator }: {
  port: number;
  host?: string;
  startSimulator?: () => Promise<Cleanup>;
}) {
  const next = spawn(process.execPath, [
    createRequire(import.meta.url).resolve("next/dist/bin/next"),
    "start", "-H", loopback, "-p", "0",
  ], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "inherit"],
    windowsHide: true,
  });
  const exited = once(next, "exit");
  const server = createServer();
  const boot = crypto.randomUUID();
  const hubs = startHubs(server);
  let stopSimulator: Cleanup | undefined;
  let stopping: Promise<void> | undefined;
  function stop() {
    return stopping ??= shutdown();
  }

  async function shutdown() {
    hubs.stop();
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    const deadline = setTimeout(() => {
      server.closeAllConnections();
      next.kill("SIGKILL");
    }, 20_000).unref();
    try {
      await Promise.all([closed, stopSimulator?.()]);
    } finally {
      next.kill();
      await exited;
      clearTimeout(deadline);
    }
  }

  const timeout = setTimeout(() => next.kill(), 60_000).unref();
  try {
    // Let the OS select a free private port, as in the foundation test harness.
    const output = createInterface({ input: next.stdout });
    const upstream = await new Promise<URL>((resolve, reject) => {
      output.on("line", (line) => {
        const address = line.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (address) resolve(new URL(address[0]));
      });
      output.once("close", () => reject(new Error("Next.js failed to start")));
    });
    const health = await fetch(new URL("/api/health", upstream));
    if (health.status !== 200 || await health.text() !== '{"status":"ok"}') {
      throw new Error("Next.js health check failed");
    }
    await hubs.ready;
    clearTimeout(timeout);
    stopSimulator = await startSimulator?.();
    server.on("request", (req, res) => {
      const proxy = request({
        hostname: loopback, port: upstream.port, path: req.url,
        method: req.method, headers: req.headers, agent: false,
      }, (response) => {
        if (req.url === "/api/health") res.setHeader("X-Runtime-Boot", boot);
        res.writeHead(response.statusCode ?? 502, response.headers);
        response.on("error", () => res.destroy()).pipe(res);
      });
      proxy.on("error", () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502).end();
      });
      res.on("close", () => proxy.destroy());
      req.pipe(proxy);
    });
    server.listen(port, host);
    await once(server, "listening");
    void Promise.race([exited, hubs.exited]).then(() => {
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
