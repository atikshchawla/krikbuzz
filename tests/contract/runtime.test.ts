import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { seedMatch } from "@/lib/server/db/match";
import type { AuthResponse } from "@/lib/contracts";
import { deliver } from "@/lib/server/simulator";
import { ObjectId } from "bson";
import { readPredictions, submitPrediction } from "@/lib/server/predictions";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { delayMongo } from "../../scripts/delayed-mongo.mjs";

const env = {
  DATABASE_URL: "", SESSION_SECRET: crypto.randomUUID(),
  KRIKBUZZ_SIMULATOR_OWNER: crypto.randomUUID(),
};
let replica: MongoMemoryReplSet;
let db: PrismaClient;
let proxy: Awaited<ReturnType<typeof delayMongo>> | undefined;

beforeAll(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: "8.0.40" }, replSet: { count: 1, ip: "127.0.0.1" },
  });
  env.DATABASE_URL = replica.getUri("krikbuzz_test");
  const push = Bun.spawn(["bun", "run", "prisma", "db", "push", "--skip-generate"], {
    env: { ...process.env, ...env }, stdout: "ignore",
  });
  expect(await push.exited).toBe(0);
  const delayMs = Number(process.env.TEST_MONGO_DELAY_MS);
  if (delayMs === 55 || delayMs === 90) {
    proxy = await delayMongo(env.DATABASE_URL, delayMs);
    env.DATABASE_URL = proxy.url;
  }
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
  proxy?.close();
  await replica?.stop();
}, 20_000);

async function withRuntime(
  check: (origin: string, publish: (events: unknown[]) => void) => Promise<void>, slowModel = false,
  extra: Record<string, string> = {},
) {
  const server = spawn("node", ["build/test/runtime.mjs"], {
    env: { ...process.env, ...env, ...extra, TEST_SLOW_MODEL: slowModel ? "1" : "" },
    stdio: ["pipe", "pipe", "inherit"],
    windowsHide: true,
  });
  const exited = new Promise((resolve) => server.once("exit", resolve));
  const lines = createInterface({ input: server.stdout });
  try {
    for await (const line of lines) {
      if (line.startsWith("http://")) return await check(line, (events) => {
        server.stdin.write(JSON.stringify(events) + "\n");
      });
    }
    throw new Error("Gateway failed to start");
  } finally {
    server.stdin.end();
    expect(await exited).toBe(0);
  }
}

test.skipIf(!process.env.REDIS_TEST_PORT)("chat publishes only approved writes to both hubs", async () => {
  await seedMatch(db, "chat");
  await deliver(db, "chat", "test", {});
  await withRuntime(async (origin) => {
    const url = origin + "/api/matches/chat/chat";
    expect((await fetch(url, { method: "POST" })).status).toBe(401);
    const signup = await fetch(origin + "/api/auth/signup", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID(), name: "Sam" }),
    });
    const { token, user } = await signup.json() as AuthResponse;
    const send = (text: string) => fetch(url, {
      method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const viewers = [1, 2].map(() => {
      const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=chat&since=0");
      const ready = Promise.withResolvers<void>();
      const events: unknown[] = [];
      ws.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === "ball") ready.resolve();
        else if (event.type !== "viewers") events.push(event);
      };
      return { ws, ready, events };
    });
    try {
      await Promise.all(viewers.map((v) => v.ready.promise));
      expect((await send("idiot")).status).toBe(422);
      expect((await send("flagged")).status).toBe(422);
      const outage = await send("timeout");
      expect(outage.status).toBe(503);
      expect(outage.headers.get("retry-after")).toBeTruthy();
      expect((await send("  ")).status).toBe(400);
      const sent = await send(" Nice catch! ");
      expect(sent.status).toBe(201);
      const { message } = await sent.json();
      expect(message.author).toEqual({ id: user.id, name: "Sam" });
      expect(message.text).toBe("Nice catch!");
      expect((await send("sixth")).status).toBe(429);
      expect(await (await fetch(url)).json()).toEqual({ messages: [message] });
      await Bun.sleep(250);
      for (const v of viewers) expect(v.events).toEqual([{ type: "chat", matchId: "chat", message }]);
    } finally {
      for (const v of viewers) v.ws.close();
    }
  }, false, {
    NODE_OPTIONS: "--import=./tests/contract/fixtures/chat-provider.mjs",
    REDIS_URL: "redis://127.0.0.1:" + Number(process.env.REDIS_TEST_PORT),
    CLOUDFLARE_ACCOUNT_ID: "fixture", CLOUDFLARE_API_TOKEN: "fixture",
  });
}, 30_000);

test("both hubs deliver auxiliary events without moving the replay cursor", async () => {
  const matchId = "aux";
  await seedMatch(db, matchId);
  const first = await deliver(db, matchId, "test", {});
  await withRuntime(async (origin, publish) => {
    const viewers = [1, 2].map(() => {
      const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=aux&since=0");
      const events: unknown[] = [];
      const replay = Promise.withResolvers<void>();
      const done = Promise.withResolvers<void>();
      ws.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type !== "viewers") events.push(event);
        if (events.length === 1) replay.resolve();
        if (events.length === 4) done.resolve();
      };
      return { ws, events, replay, done };
    });
    try {
      await Promise.all(viewers.map((v) => v.replay.promise));
      const extra = [
        { type: "commentary", matchId, ballSeq: 1, text: "No run." },
        { type: "leaderboard", matchId, gameId: first!.gameId, standings: [] },
        { type: "chat", matchId, message: {
          id: "one", author: { id: "fan", name: "Sam" }, text: "Hi", timestamp: first!.timestamp,
        } },
      ];
      publish([{ ...extra[0], matchId: "other" }, ...extra]);
      await Promise.race([Promise.all(viewers.map((v) => v.done.promise)), Bun.sleep(1500)]);
      for (const viewer of viewers) expect(viewer.events).toEqual([first, ...extra]);
      const second = await deliver(db, matchId, "test", { batRuns: 1 });
      await Bun.sleep(1000);
      for (const viewer of viewers) expect(viewer.events).toEqual([first, ...extra, second]);
    } finally {
      for (const viewer of viewers) viewer.ws.close();
    }
  });
}, 20_000);

test("both hubs receive the same settled standings as the guest endpoint", async () => {
  const matchId = "ranked";
  await seedMatch(db, matchId);
  const fan = await db.user.create({ data: { name: "Dev", email: "dev@example.test" } });
  await submitPrediction(db, matchId, fan.id, { innings: 1, over: 1, bucket: "0-5" });
  const first = await deliver(db, matchId, "writer", {});
  await withRuntime(async (origin) => {
    const viewers = [1, 2].map(() => {
      const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=ranked&since=0");
      const ready = Promise.withResolvers<void>();
      const update = Promise.withResolvers<unknown>();
      ws.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === "ball") ready.resolve();
        if (event.type === "leaderboard") update.resolve(event);
      };
      return { ws, ready, update };
    });
    try {
      await Promise.all(viewers.map((v) => v.ready.promise));
      for (let i = 1; i < 6; i++) await deliver(db, matchId, "writer", {});
      const updates = await Promise.race([
        Promise.all(viewers.map((v) => v.update.promise)), Bun.sleep(5000).then(() => []),
      ]);
      const board = await (await fetch(origin + "/api/matches/ranked/leaderboard")).json();
      expect(board).toEqual({
        gameId: first!.gameId, standings: [{ userId: fan.id, name: "Dev", points: 10, rank: 1 }],
      });
      const event = { type: "leaderboard", matchId, ...board };
      expect(updates).toEqual([event, event]);
    } finally {
      for (const viewer of viewers) viewer.ws.close();
    }
  });
}, 25_000);

function upgrade(origin: string, path: string) {
  return new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(origin.replace("http:", "ws:") + path);
    const timeout = setTimeout(() => { reject(new Error("Timed out")); ws.close(); }, 3000);
    ws.addEventListener("close", () => clearTimeout(timeout));
    ws.onopen = () => { resolve(); ws.close(); };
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
            const event = JSON.parse(data);
            if (event.type === "ball") events.push(event);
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

test("both hubs recover a final admin commit within one second without another tick", async () => {
  const id = "admin";
  await seedMatch(db, id);
  const first = await deliver(db, id, env.KRIKBUZZ_SIMULATOR_OWNER, {});
  await withRuntime(async (origin) => {
    const signup = await fetch(origin + "/api/auth/signup", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: crypto.randomUUID() + "@example.test", name: "Test", password: crypto.randomUUID(),
      }),
    });
    const { token, user } = await signup.json() as AuthResponse;
    await db.user.update({ where: { id: user.id }, data: { role: "admin" } });
    const viewers = [1, 2].map(() => {
      const socket = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=admin&since=0");
      const replay = Promise.withResolvers<unknown>();
      const live = Promise.withResolvers<unknown>();
      socket.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type !== "ball") return;
        if (event.seq === first!.seq) replay.resolve(event);
        else live.resolve(event);
      };
      return { socket, replay, live };
    });
    try {
      expect(await Promise.all(viewers.map((v) => v.replay.promise))).toEqual([first, first]);
      const response = await fetch(origin + "/api/matches/admin/simulate", {
        method: "POST", headers: { authorization: "Bearer " + token },
      });
      expect(response.status).toBe(200);
      const event = await response.json();
      const events = await Promise.race([
        Promise.all(viewers.map((v) => v.live.promise)),
        Bun.sleep(1000).then(() => []),
      ]);
      expect(events).toEqual([event, event]);
    } finally {
      for (const viewer of viewers) viewer.socket.close();
    }
  });
}, 20_000);

test("50 viewers keep up during settlement and slow commentary, replay five balls and resume after restart", async () => {
  const matchId = "worker-overlap";
  const fan = new ObjectId().toHexString();
  await seedMatch(db, matchId);
  expect(await submitPrediction(db, matchId, fan, { innings: 1, over: 1, bucket: "0-5" })).toBe("accepted");
  let boot = "";
  let last = 0;
  await withRuntime(async (origin) => {
    const response = await fetch(origin + "/api/health");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.text()).toBe('{"status":"ok"}');
    boot = response.headers.get("x-runtime-boot")!;
    const probe = Bun.spawn(["node", "--experimental-strip-types", "runtime/probe.ts", origin, "--50"], {
      stdout: "pipe", stderr: "inherit",
    });
    // Complete a deterministic over on the same gateway while demo is live.
    for (let i = 0; i < 6; i++) await deliver(db, matchId, "test", {});
    const output = await new Response(probe.stdout).text();
    expect(await probe.exited).toBe(0);
    console.log(output);
    const report = JSON.parse(output);
    expect(report).toMatchObject({ boot, hubs: [25, 25], replayed: 5, samples: 300 });
    expect(report.maxMs).toBeLessThan(1000);
    const maxima = [];
    expect(report.deliveries).toHaveLength(6);
    for (const [i, delivery] of report.deliveries.entries()) {
      expect(delivery.seq).toBe(report.baseline + i + 1);
      expect(delivery.hubs).toMatchObject([{ hub: "1" }, { hub: "2" }]);
      for (const hub of delivery.hubs) {
        expect(hub.minMs).toBeLessThanOrEqual(hub.maxMs);
        maxima.push(hub.maxMs);
      }
    }
    expect(Math.max(...maxima)).toBe(report.maxMs);
    last = report.through;
    const history = await fetch(origin + "/api/matches/demo/commentary");
    expect((await history.json()).lines.length).toBeGreaterThan(0);
    const lines = await fetch(origin + "/api/matches/" + matchId + "/commentary");
    expect((await lines.json()).lines).toHaveLength(6);
    expect((await readPredictions(db, matchId, fan))?.recent).toMatchObject([
      { over: 1, runs: 0, points: 10 },
    ]);
  }, true, {
    REDIS_URL: process.env.REDIS_TEST_PORT ? "redis://127.0.0.1:" + Number(process.env.REDIS_TEST_PORT) : "",
  });
  await withRuntime(async (origin) => {
    const response = await fetch(origin + "/api/health");
    expect(response.headers.get("x-runtime-boot")).not.toBe(boot);
    const ws = new WebSocket(origin.replace("http:", "ws:") + "/ws?matchId=demo&since=" + (last - 1));
    const received: unknown[] = [];
    try {
      await new Promise<void>((resolve, reject) => {
        ws.onmessage = ({ data }) => {
          const event = JSON.parse(data);
          if (event.type !== "ball") return;
          received.push(event);
          if (received.length === 2) resolve();
        };
        ws.onclose = () => reject(new Error("Stream stopped after restart"));
      });
      const history = await fetch(origin + "/api/matches/demo/balls?since=" + (last - 1));
      expect(received).toEqual((await history.json()).balls.slice(0, 2));
      expect(received).toMatchObject([{ seq: last }, { seq: last + 1 }]);
    } finally {
      ws.close();
    }
  });
}, 70_000);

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

test("explicit --100 samples six live balls across both hubs", async () => {
  await withRuntime(async origin => {
    const probe = Bun.spawn(["node", "--experimental-strip-types", "runtime/probe.ts", origin, "--100"], {
      stdout: "pipe", stderr: "inherit",
    });
    const output = await new Response(probe.stdout).text();
    expect(await probe.exited).toBe(0);
    const report = JSON.parse(output);
    expect(report).toMatchObject({ hubs: [50, 50], samples: 600, replayed: 5 });
    for (const delivery of report.deliveries) {
      expect(delivery.hubs).toMatchObject([{ atOrAbove1s: 0 }, { atOrAbove1s: 0 }]);
    }
  });
}, 40_000);
