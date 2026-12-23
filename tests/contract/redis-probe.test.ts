import { expect, test } from "bun:test";

function run(url: string) {
  return Bun.spawnSync([process.execPath, "runtime/redis-probe.ts"], {
    env: { ...process.env, REDIS_URL: url },
    timeout: 15_000,
  });
}

test("Redis probe refuses plaintext without printing connection details", () => {
  const result = run("redis://invalid-endpoint.example.test");
  expect(result.exitCode).toBe(1);
  expect(result.stderr.toString().trim()).toBe("Redis TLS probe failed");
  expect(result.stdout.toString()).toBe("");
});

test.skipIf(!process.env.TEST_REDIS_URL)("two TLS subscribers receive one probe publication", () => {
  const result = run(process.env.TEST_REDIS_URL!);
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.toString())).toMatchObject({ subscribers: 2, published: 1 });
}, 20_000);
