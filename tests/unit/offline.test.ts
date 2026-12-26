import { saveScorecard } from "@/lib/offline";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("only match navigations get the static fallback and online HTML stays network-only", async () => {
  const origin = "https://example.org";
  const handlers: Record<string, (event: object) => void> = {};
  const cached: string[] = [];
  const shell = new Response("public shell");
  const account = new Response("personalized");
  let online = true;
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: { location: { origin }, addEventListener(name: string, fn: typeof handlers[string]) { handlers[name] = fn; } },
    caches: { open: async () => ({
      add: (request: Request) => {
        expect(request.credentials).toBe("omit");
        cached.push(new URL(request.url).pathname);
      },
      match: (path: string) => cached.includes(path) ? shell : undefined,
    }) },
    Request: class {
      constructor(public url: URL, options: RequestInit) { Object.assign(this, options); }
    },
    fetch: async () => {
      if (!online) throw new Error("offline");
      return account;
    },
  });
  let installed;
  handlers.install({ waitUntil(promise: Promise<void>) { installed = promise; } });
  await installed;
  expect(cached).toEqual(["/offline.html"]);
  function visit(path: string, method = "GET", mode = "navigate") {
    let result: Promise<Response> | undefined;
    handlers.fetch({
      request: { url: new URL(path, origin).href, method, mode },
      respondWith(response: Promise<Response>) { result = response; },
    });
    return result;
  }
  expect(await visit("/")).toBe(account);
  online = false;
  expect(await visit("/?panel=scorecard")).toBe(shell);
  for (const path of ["/login", "/api/auth/session", "/api/matches/demo/chat", "https://other.example/"]) {
    expect(visit(path)).toBeUndefined();
  }
  expect(visit("/", "POST")).toBeUndefined();
  expect(visit("/", "GET", "cors")).toBeUndefined();
});


test("offline storage keeps the latest public figures without delivery or account payloads", () => {
  const score = { runs: 4, wickets: 0, legalBalls: 1, target: null, extra: "private" };
  const feed = {
    seq: 2, matchId: "demo", gameId: "one", innings: 1 as const, score,
    battingTeam: "Hawks", bowlingTeam: "Foxes", lineups: { 1: [], 2: [] },
    balls: [], user: "private", chat: "private",
    scorecard: { 1: {
      score, overs: [score], partnership: null, fallOfWickets: [], overConceded: 4, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      batters: [{ name: "Ari", runs: 4, balls: 1, fours: 1, sixes: 0, dismissal: null }],
      bowlers: [],
    } },
  };
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); } };
  saveScorecard(feed, 100, storage);
  saveScorecard({ ...feed, seq: 1 }, 200, storage);
  expect(data.size).toBe(1);
  const [saved] = data.values();
  expect(saved).not.toContain("private");
  expect(JSON.parse(saved)).toMatchObject({ seq: 2, updated: 100 });
  expect(saved).toContain("Ari");
  expect(saved).toContain("4/0");
});
