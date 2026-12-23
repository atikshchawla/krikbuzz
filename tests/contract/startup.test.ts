import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";

test("production startup exits on a malformed endpoint without logging it", () => {
  const marker = "invalid-endpoint.example.test";
  const result = spawnSync(
    "node",
    [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "0"],
    {
      env: { ...process.env, NODE_ENV: "production", REDIS_URL: marker },
      encoding: "utf8",
      timeout: 8_000,
      windowsHide: true,
    },
  );

  expect(result.status).toBe(1);
  const output = result.stdout + result.stderr;
  expect(output.includes("Invalid REDIS_URL")).toBe(true);
  expect(output.includes(marker)).toBe(false);
}, 10_000);
