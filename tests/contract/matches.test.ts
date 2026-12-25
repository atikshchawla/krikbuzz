import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import type { AuthResponse } from "@/lib/contracts";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { productionServer } from "./server";

const env: Record<string, string> = {
  SESSION_SECRET: crypto.randomUUID(),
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
}, 60_000);

const url = productionServer(env);

afterAll(async () => {
  await db?.$disconnect();
  await replica?.stop();
}, 20_000);

test("public matches and the guest home reflect the latest committed score without private state", async () => {
  const matches = async () => {
    const res = await fetch(url("/api/matches"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    return res.json();
  };
  const { matches: [demo] } = await matches();
  expect(demo).toMatchObject({ matchId: "demo", seq: 0, predictionTarget: { over: 1 } });
  const delivery = await deliver(db, "demo", "contract", { batRuns: 4 });
  expect(await matches()).toEqual({ matches: [{
    matchId: "demo", gameId: demo.gameId, innings: 1, seq: 1,
    battingTeam: "Harbour Hawks", bowlingTeam: "Summit Foxes",
    score: { runs: 4, wickets: 0, legalBalls: 1, target: null },
    predictionTarget: { gameId: demo.gameId, innings: 1, over: 2 },
  }] });
  const response = await fetch(url("/"));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('href="/login"');
  expect(html).toContain("Harbour Hawks");
  expect(html).toContain("4/0");
  expect(html).toContain(delivery!.bowler + " to " + delivery!.striker);
  const scorecard = await (await fetch(url("/?panel=scorecard"))).text();
  expect(scorecard).toContain('href="?panel=feed"');
  expect(scorecard).toContain('href="?panel=scorecard"');
  expect(scorecard).toContain('aria-current="page"');
  expect(scorecard).toContain("<table");
  expect(scorecard).toContain("Yet to bat");
});

test("the leaderboard panel opens directly for guests", async () => {
  const html = await (await fetch(url("/?panel=leaderboard"))).text();
  expect(html.includes('href="?panel=leaderboard"')).toBe(true);
  expect(html.includes("Loading standings")).toBe(true);
});

test("guests see final standings until the first ball of the next game", async () => {
  const id = "rankings";
  await seedMatch(db, id);
  const board = () => fetch(url("/api/matches/rankings/leaderboard"));
  const initial = await board();
  expect(initial.status).toBe(200);
  expect(initial.headers.get("cache-control")).toContain("no-store");
  const { currentGameId: gameId } = await db.match.findUniqueOrThrow({ where: { id } });
  expect(await initial.json()).toEqual({ gameId, standings: [] });

  const fan = await db.user.create({ data: { name: "Ari", email: "ari@example.test" } });
  const row = { userId: fan.id, points: 10 };
  await db.standing.create({ data: { gameId, ...row } });
  for (let i = 0; i < 10; i++) await deliver(db, id, "writer", { dismissal: "bowled" });
  await deliver(db, id, "writer", { batRuns: 1 });
  expect(await (await board()).json()).toEqual({
    gameId, standings: [{ ...row, name: "Ari", rank: 1 }],
  });
  const next = await deliver(db, id, "writer", {});
  expect(next!.gameId).not.toBe(gameId);
  expect(await (await board()).json()).toEqual({ gameId: next!.gameId, standings: [] });
  expect((await fetch(url("/api/matches/missing/leaderboard"))).status).toBe(404);
}, 15_000);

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

test("a fan cannot change the score and an admin commits one delivery under the active lease", async () => {
  const id = "authorized";
  await seedMatch(db, id);
  const first = await deliver(db, id, env.KRIKBUZZ_SIMULATOR_OWNER, { batRuns: 1 });
  const signup = await fetch(url("/api/auth/signup"), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Test fan", email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID(),
    }),
  });
  expect(signup.status).toBe(200);
  const { user, token } = await signup.json() as AuthResponse;
  const simulate = () => fetch(url("/api/matches/" + id + "/simulate"), {
    method: "POST", headers: { authorization: "Bearer " + token },
  });
  const history = async () => (await fetch(url("/api/matches/" + id + "/balls?since=0"))).json();
  expect((await simulate()).status).toBe(403);
  expect(await history()).toEqual({ balls: [first] });

  // Change only this disposable fixture's server-side role, retaining the same session.
  await db.user.update({ where: { id: user.id }, data: { role: "admin" } });
  const res = await simulate();
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  const event = await res.json();
  expect(event).toMatchObject({ type: "ball", matchId: id, seq: 2, attempt: 2 });
  expect(await history()).toEqual({ balls: [first, event] });
}, 15_000);
