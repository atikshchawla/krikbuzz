import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { once } from "node:events";

test("production startup exits on a malformed endpoint without logging it", async () => {
  const marker = "invalid-endpoint.example.test";
  // Bun on Windows can report an immediate spawnSync timeout after other suites.
  const child = spawn(
    "node",
    [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "0"],
    {
      env: { ...process.env, NODE_ENV: "production", REDIS_URL: marker },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 8_000,
      windowsHide: true,
    },
  );

  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  }
  const [status] = await once(child, "close");
  expect(status).toBe(1);
  expect(output.includes("Invalid REDIS_URL")).toBe(true);
  expect(output.includes(marker)).toBe(false);
}, 10_000);
