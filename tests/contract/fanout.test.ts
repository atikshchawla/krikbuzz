import { expect, test } from "bun:test";

test.skipIf(!process.env.REDIS_TEST_PORT)("both Node hubs subscribe and recover with disposable Redis", async () => {
  const build = await Bun.build({
    entrypoints: ["tests/contract/fixtures/fanout.ts", "runtime/hub.ts"],
    outdir: "build/fanout", target: "node", packages: "external", naming: "[name].mjs",
  });
  expect(build.success).toBe(true);
  const child = Bun.spawn(["node", "build/fanout/fanout.mjs"], {
    env: { ...process.env, REDIS_URL: "", DATABASE_URL: "" },
    stdout: "inherit", stderr: "inherit",
  });
  expect(await child.exited).toBe(0);
}, 30_000);
