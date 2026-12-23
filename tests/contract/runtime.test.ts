import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

async function withRuntime(check: (origin: string) => Promise<void>) {
  await Bun.build({
    entrypoints: ["tests/contract/fixtures/runtime.ts"],
    outdir: "build/test",
    target: "node",
    packages: "external",
    naming: "runtime.mjs",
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
