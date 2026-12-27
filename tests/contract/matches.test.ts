import { afterAll, beforeAll, expect, test } from "bun:test";
import { PrismaClient } from "@prisma/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import type { AuthResponse, LiveEvent } from "@/lib/contracts";
import { startRankedSettlement } from "@/lib/server/leaderboard";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { productionServer } from "./server";

const env: Record<string, string> = {
  CLOUDFLARE_ACCOUNT_ID: "", CLOUDFLARE_API_TOKEN: "",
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
    battingTeam: "Mumbai", bowlingTeam: "Chennai",
    score: { runs: 4, wickets: 0, legalBalls: 1, target: null },
    predictionTarget: { gameId: demo.gameId, innings: 1, over: 2 },
  }] });
  const response = await fetch(url("/"));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('href="/login"');
  expect(html).toContain("Mumbai");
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
  const links = Array.from(html.matchAll(/href="\?panel=(\w+)"/g), (match) => match[1]);
  expect(links.slice(0, 6)).toEqual(["feed", "scorecard", "predictions", "leaderboard", "chat", "ask"]);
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

test("the match header follows the browser session and keeps the scorecard selected", async () => {
  const page = url("/?panel=scorecard");
  const fan = { name: "Asha Patel", email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID() };
  const signup = await fetch(url("/api/auth/signup"), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fan),
  });
  expect(signup.status).toBe(200);
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  const home = async () => (await fetch(page, { headers: { cookie } })).text();
  const html = await home();
  expect(html.includes(fan.name)).toBe(true);
  expect(html.includes("Sign out")).toBe(true);
  expect(html.includes("Sign in")).toBe(false);
  expect(html.includes(fan.email)).toBe(false);
  expect(html.includes(cookie.split("=")[1])).toBe(false);

  const logout = await fetch(url("/api/auth/logout"), {
    method: "POST", headers: { cookie, origin: page.origin },
  });
  expect(logout.status).toBe(204);
  const guest = await home();
  expect(guest.includes(fan.name)).toBe(false);
  expect(guest.includes('href="/login?panel=scorecard"')).toBe(true);
}, 15_000);

test("the predictions link opens the panel and keeps picks unavailable until connected", async () => {
  const home = await (await fetch(url("/"))).text();
  expect(home.includes('href="?panel=predictions"')).toBe(true);
  const panel = await (await fetch(url("/?panel=predictions"))).text();
  expect(panel).toContain('href="?panel=predictions" aria-current="page"');
  expect(panel).toContain("Predict the next over");
  expect(panel).toContain("Waiting for the live score");
  expect(panel).not.toContain("Lock my pick");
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

test("reconnecting guests get stored commentary even with generation disabled", async () => {
  await seedMatch(db, "lines");
  await deliver(db, "lines", "sim", { batRuns: 6 });
  const ball = await db.ball.findFirstOrThrow({ where: { matchId: "lines" } });
  await db.commentary.create({ data: { ballId: ball.id, text: "Six!", model: "fixture" } });
  const response = await fetch(url("/api/matches/lines/commentary"));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    enabled: false, lines: [{ type: "commentary", matchId: "lines", ballSeq: 1, text: "Six!" }],
  });
});

test("predictions require a fan, validate the advertised target and keep saved picks private", async () => {
  await seedMatch(db, "picks");
  const endpoint = url("/api/matches/picks/predictions");
  const guest = await fetch(endpoint);
  expect(guest.status).toBe(200);
  expect(guest.headers.get("cache-control")).toContain("no-store");
  const { target, bucket } = await guest.json();
  expect(target).toMatchObject({ innings: 1, over: 1 });
  expect(bucket).toBeNull();

  const signup = await fetch(url("/api/auth/signup"), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Fan", email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID(),
    }),
  });
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  const { token } = await signup.json() as AuthResponse;
  const bearer = { authorization: "Bearer " + token };
  const post = (body: unknown, headers: Record<string, string> = bearer) => fetch(endpoint, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const pick = { innings: 1, over: 1, bucket: "0-5" };
  expect((await post(pick, {})).status).toBe(401);
  expect((await post(pick, { cookie, origin: "https://foreign.test" })).status).toBe(403);
  for (const invalid of [null, { innings: "1" }, { over: 0 }, { over: 21 }, { over: 1.5 },
    { bucket: "5-10" }, { gameId: null }]) {
    expect((await post(invalid && { ...pick, ...invalid })).status).toBe(400);
  }
  expect((await post({ ...pick, gameId: "stale" })).status).toBe(409);
  expect((await post({ ...pick, userId: "spoof", points: 10 })).status).toBe(201);
  expect((await post(pick)).status).toBe(409);
  const saved = await fetch(endpoint, { headers: bearer });
  expect(saved.headers.get("cache-control")).toContain("no-store");
  expect(await saved.json()).toMatchObject({ target, bucket: "0-5" });
  expect(await (await fetch(endpoint)).json()).toMatchObject({ bucket: null });
  await deliver(db, "picks", "sim", { wides: 1 });
  expect((await post(pick)).status).toBe(409);
  expect((await post({ ...target, over: 2, bucket: "11+" }, {
    cookie, origin: endpoint.origin,
  })).status).toBe(201);
  for (let i = 0; i < 6; i++) await deliver(db, "picks", "sim", {});
  const published = Promise.withResolvers<LiveEvent>();
  const stop = startRankedSettlement(db, (event) => {
    if (event.matchId === "picks") published.resolve(event);
  });
  try {
    const event = await published.promise;
    const board = await (await fetch(url("/api/matches/picks/leaderboard"))).json();
    expect(event).toEqual({ type: "leaderboard", matchId: "picks", ...board });
    expect(board).toMatchObject({
      gameId: target.gameId, standings: [{ name: "Fan", points: 10, rank: 1 }],
    });
    expect(await (await fetch(endpoint, { headers: bearer })).json()).toMatchObject({
      standing: { points: 10, rank: 1 },
    });
    expect(await (await fetch(endpoint)).json()).toMatchObject({ standing: null });
  } finally {
    await stop();
  }
}, 15_000);

test("Ask protects the route, answers through the stored sequence and refuses forecasts", async () => {
  await seedMatch(db, "ask");
  await deliver(db, "ask", "contract", { batRuns: 4, noBalls: 1 });
  const signup = await fetch(url("/api/auth/signup"), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Test fan", email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID(),
    }),
  });
  const { token } = await signup.json() as AuthResponse;
  const ask = (question: string, headers: Record<string, string> = {}) =>
    fetch(url("/api/matches/ask/ask"), {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ question }),
    });
  expect((await ask("Score?")).status).toBe(401);
  const bearer = { authorization: "Bearer " + token };
  const response = await ask("Who is the top scorer?", bearer);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    answer: "Ari Shah leads with 4 runs.", sourceSeq: 1,
  });
  const context = response.headers.get("X-Ask-Context");
  expect(context).toBeTruthy();
  const follow = await ask("And in the second innings?", { ...bearer, "X-Ask-Context": context! });
  expect(await follow.json()).toEqual({ answer: "No deliveries recorded for innings 2 yet.", sourceSeq: 1 });
  const fallback = await ask("Who scored the most runs?", bearer);
  expect(await fallback.json()).toEqual({
    answer: "Ari Shah leads with 4 runs.", sourceSeq: 1, aiUnavailable: true,
  });
  expect(await (await ask("Who will win?", bearer)).json()).toEqual({
    answer: "I can only answer questions about recorded play in this game.",
  });
}, 15_000);

test("direct admin access checks the current role on every uncached page and API request", async () => {
  const email = crypto.randomUUID() + "@example.test";
  const signup = await fetch(url("/api/auth/signup"), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Private fixture", email, password: crypto.randomUUID() }),
  });
  expect(signup.status).toBe(200);
  const { user, token } = await signup.json() as AuthResponse;
  const cookie = signup.headers.get("set-cookie")!.split(";")[0];
  async function check(status: number) {
    const headers = new Headers();
    if (status !== 401) headers.set("cookie", cookie);
    const page = await fetch(url("/admin"), { headers });
    const api = await fetch(url("/api/admin/resources"), { headers });
    expect(page.headers.get("cache-control")).toContain("no-store");
    expect(api.headers.get("cache-control")).toContain("no-store");
    expect(api.status).toBe(status);
    const html = await page.text();
    const json = await api.text();
    for (const value of [email, user.name, token]) expect(html + json).not.toContain(value);
    if (status === 200) {
      expect(html).toContain("Match operations");
      expect(html).toContain("Simulate one ball");
      const data = JSON.parse(json);
      expect(data.storage.dataBytes).toBeGreaterThan(0);
      expect(data.match.seq).toBeGreaterThanOrEqual(0);
      expect(data.pendingCommentary.count).toBeGreaterThanOrEqual(0);
    } else {
      expect(html).toContain("Admin access required");
      expect(html).not.toContain("AI budgets");
      expect(html).not.toContain("Simulate one ball");
      expect(Object.keys(JSON.parse(json))).toEqual(["error"]);
    }
  }
  await check(401);
  await check(403);
  await db.user.update({ where: { id: user.id }, data: { role: "admin" } });
  await check(200);
  await db.user.update({ where: { id: user.id }, data: { role: "fan" } });
  await check(403);
});
