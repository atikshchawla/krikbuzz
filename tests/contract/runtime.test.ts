import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const env = {
  DATABASE_URL: "", SESSION_SECRET: crypto.randomUUID(),
  KRIKBUZZ_SIMULATOR_OWNER: crypto.randomUUID(),
};
let replica: MongoMemoryReplSet;
let db: PrismaClient;

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: "8.0.40" }, replSet: { count: 1, ip: "127.0.0.1" },
  });
  env.DATABASE_URL = replica.getUri("krikbuzz_test");
  const push = Bun.spawn(["bun", "run", "prisma", "db", "push", "--skip-generate"], {
    env: { ...process.env, ...env }, stdout: "ignore",
  });
  expect(await push.exited).toBe(0);
  db = new PrismaClient({ datasourceUrl: env.DATABASE_URL });
  await seedMatch(db);
  await Bun.build({
    entrypoints: ["tests/contract/fixtures/runtime.ts", "runtime/hub.ts"],
    outdir: "build/test",
    target: "node",
    packages: "external",
    naming: "[name].mjs",
  });
}, 60_000);

afterAll(async () => {
  await db?.$disconnect();
  await replica?.stop();
}, 20_000);

async function withRuntime(check: (origin: string) => Promise<void>) {
  const server = spawn("node", ["build/test/runtime.mjs"], {
    env: { ...process.env, ...env },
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

function upgrade(origin: string, path: string) {
  return new Promise<string>((resolve, reject) => {
    const ws = new WebSocket(origin.replace("http:", "ws:") + path);
    const timeout = setTimeout(() => ws.close(), 3000);
    ws.addEventListener("close", () => clearTimeout(timeout));
    ws.onclose = ({ code, reason }) => code === 1000 ? resolve(reason) : reject(new Error("Rejected"));
    ws.onerror = () => reject(new Error("Rejected"));
  });
}

test("a guest receives every stored ball after the cursor, including extras", async () => {
  await seedMatch(db, "replay");
  const first = await deliver(db, "replay", "test", { wides: 1 });
  const second = await deliver(db, "replay", "test", { batRuns: 4 });
  await withRuntime(async (origin) => {
    for (const since of [0, 1]) {
      const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=replay&since=" + since);
      const events: unknown[] = [];
      try {
        await new Promise<void>((resolve, reject) => {
          ws.onmessage = ({ data }) => {
            events.push(JSON.parse(data));
            if (events.length === 2 - since) resolve();
          };
          ws.onclose = () => reject(new Error("Closed before replay"));
        });
        expect(events).toEqual([first, second].slice(since));
      } finally {
        ws.close();
      }
    }
  });
}, 20_000);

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
