import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { probe } from "../../runtime/probe";

async function withRuntime(check: (origin: string) => Promise<void>) {
  await Bun.build({
    entrypoints: ["tests/contract/fixtures/runtime.ts", "runtime/hub.ts"],
    outdir: "build/test",
    target: "node",
    packages: "external",
    naming: "[name].mjs",
  });
  const server = spawn("node", ["build/test/runtime.mjs"], {
    stdio: ["pipe", "pipe", "inherit"],
    windowsHide: true,
  });
  const exited = new Promise((resolve) => server.once("exit", resolve));
  const lines = createInterface({ input: server.stdout });
  try {
    for await (const line of lines) {
      if (line.startsWith("http://")) return await check(line);
    }
    throw new Error("Gateway failed to start");
  } finally {
    server.stdin.end();
    expect(await exited).toBe(0);
  }
}

test("a gateway with one simulator owner serves production health and drains once", async () => {
  await withRuntime(async (origin) => {
    const response = await fetch(origin + "/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe('{"status":"ok"}');
  });
}, 20_000);

function upgrade(origin: string, path: string) {
  return new Promise<string>((resolve, reject) => {
    const ws = new WebSocket(origin.replace("http:", "ws:") + path);
    const timeout = setTimeout(() => ws.close(), 3000);
    ws.addEventListener("close", () => clearTimeout(timeout));
    ws.onclose = ({ code, reason }) => code === 1000 ? resolve(reason) : reject(new Error("Rejected"));
    ws.onerror = () => reject(new Error("Rejected"));
  });
}

test("native upgrades reach both probe hubs across a restart", async () => {
  let lastBoot = "";
  for (let boot = 0; boot < 2; boot++) {
    await withRuntime(async (origin) => {
      const report = await probe(origin, 50);
      expect(report.hubs).toEqual([25, 25]);
      expect(report.boot).not.toBe(lastBoot);
      lastBoot = report.boot;
      console.log(JSON.stringify(report));
    });
  }
}, 40_000);

test("upgrades require the exact path, one match and a safe nonnegative cursor", async () => {
  await withRuntime(async (origin) => {
    for (const path of [
      "/other?matchId=demo&since=0", "/ws?since=0", "/ws?matchId=demo",
      "/ws?matchId=demo&since=-1", "/ws?matchId=demo&since=1.5",
      "/ws?matchId=demo&since=9007199254740992", "/ws?matchId=demo&since=1&since=2",
    ]) {
      await expect(upgrade(origin, path)).rejects.toThrow("Rejected");
    }
  });
}, 20_000);
