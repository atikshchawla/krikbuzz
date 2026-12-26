import { expect, test } from "bun:test";

test("live viewer totals follow connections across both hubs", async () => {
  const build = await Bun.build({
    entrypoints: ["tests/contract/fixtures/viewers.ts", "runtime/hub.ts"],
    outdir: "build/viewers", target: "node", packages: "external", naming: "[name].mjs",
  });
  expect(build.success).toBe(true);
  const child = Bun.spawn(["node", "build/viewers/viewers.mjs"], {
    env: { ...process.env, REDIS_URL: "", DATABASE_URL: "" },
    stdout: "inherit", stderr: "inherit",
  });
  expect(await child.exited).toBe(0);
}, 20_000);
