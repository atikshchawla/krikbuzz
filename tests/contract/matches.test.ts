import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { productionServer } from "./server";

const env: Record<string, string> = {};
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
}, 60_000);

const url = productionServer(env);

afterAll(async () => {
  await db?.$disconnect();
  await replica?.stop();
}, 20_000);

test("public matches reflect the latest committed score and eligible prediction without private state", async () => {
  const matches = async () => {
    const res = await fetch(url("/api/matches"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    return res.json();
  };
  const { matches: [demo] } = await matches();
  expect(demo).toMatchObject({ matchId: "demo", seq: 0, predictionTarget: { over: 1 } });
  await deliver(db, "demo", "contract", { batRuns: 4 });
  expect(await matches()).toEqual({ matches: [{
    matchId: "demo", gameId: demo.gameId, innings: 1, seq: 1,
    battingTeam: "Harbour Hawks", bowlingTeam: "Summit Foxes",
    score: { runs: 4, wickets: 0, legalBalls: 1, target: null },
    predictionTarget: { gameId: demo.gameId, innings: 1, over: 2 },
  }] });
});

test("history returns every attempt after a single safe cursor in sequence order", async () => {
  await seedMatch(db, "replay");
  const a = await deliver(db, "replay", "contract", { wides: 1 });
  const b = await deliver(db, "replay", "contract", { batRuns: 2 });
  const get = (query: string) => fetch(url("/api/matches/replay/balls" + query));
  const all = await get("?since=0");
  expect(all.status).toBe(200);
  expect(all.headers.get("cache-control")).toContain("no-store");
  expect(await all.json()).toEqual({ balls: [a, b] });
  expect(await (await get("?since=1")).json()).toEqual({ balls: [b] });
  expect(await (await get("?since=2")).json()).toEqual({ balls: [] });
  for (const invalid of ["-1", "1.2", "1e2", "", "0&since=1", "9007199254740992"]) {
    expect((await get("?since=" + invalid)).status).toBe(400);
  }
  expect((await fetch(url("/api/matches/missing/balls?since=0"))).status).toBe(404);
});

test("anonymous and unverified admin triggers fail closed", async () => {
  for (const headers of [new Headers(), new Headers({ authorization: "Bearer invalid" })]) {
    const res = await fetch(url("/api/matches/demo/simulate"), { method: "POST", headers });
    expect(res.status).toBe(401);
  }
});
