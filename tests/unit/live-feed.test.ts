import { connectFeed } from "../../app/live-connection";
import { expect, test } from "bun:test";
import type { BallEvent, MatchSnapshot } from "@/lib/contracts";
import { advanceFeed, initialFeed, mergeCommentary } from "@/lib/live-feed";

const snapshot: MatchSnapshot = {
  matchId: "demo", gameId: "one", seq: 13, innings: 1, predictionTarget: null,
  battingTeam: "Hawks", bowlingTeam: "Foxes",
  score: { runs: 16, wickets: 1, legalBalls: 12, target: null },
};
const ball: BallEvent = {
  type: "ball", matchId: "demo", gameId: "one", seq: 14, innings: 1,
  over: 3, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej",
  timestamp: "2026-01-01T00:00:00Z", batRuns: 4, wicket: null,
  extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
  score: { runs: 20, wickets: 1, legalBalls: 13, target: null },
};

test("the card separates bat runs, balls faced and extras from the bowler's figures", () => {
  const history = [
    { ...ball, seq: 1, batRuns: 0, extras: { ...ball.extras, wides: 2 } },
    { ...ball, seq: 2, extras: { ...ball.extras, noBalls: 1 } },
    { ...ball, seq: 3, batRuns: 0, extras: { ...ball.extras, byes: 2 } },
    { ...ball, seq: 4, batRuns: 0, extras: { ...ball.extras, legByes: 2 } },
    { ...ball, seq: 5, batRuns: 6 },
    { ...ball, seq: 6, batRuns: 0, wicket: { player: "Ari", kind: "caught" } },
  ];
  const feed = initialFeed(snapshot, history);
  expect(feed.scorecard[1]).toMatchObject({
    batters: [
      { name: "Ari", runs: 10, balls: 5, fours: 1, sixes: 1, dismissal: "caught b Tej" },
      { name: "Dev", runs: 0, balls: 0, dismissal: null },
    ],
    bowlers: [{ name: "Tej", runs: 13, legalBalls: 4, wickets: 1, wides: 2, noBalls: 1 }],
    extras: { wides: 2, noBalls: 1, byes: 2, legByes: 2 },
  });
});

test("a maiden can include byes and a run out, and a replay doesn't award it twice", () => {
  const history = Array.from({ length: 6 }, (_, i) => ({
    ...ball, seq: i + 1, over: 1, attempt: i + 1, batRuns: 0,
    score: { runs: 2, wickets: Number(i === 5), legalBalls: i + 1, target: null },
    extras: { ...ball.extras, byes: i === 0 ? 2 : 0 },
    wicket: i === 5 ? { player: "Dev", kind: "run out" } : null,
  }));
  const start = initialFeed({ ...snapshot, seq: 5 }, history);
  const last = history[5];
  const end = advanceFeed(start, last)!;
  expect(start.scorecard[1]?.bowlers[0].maidens).toBe(0);
  expect(advanceFeed(end, last)?.scorecard[1]).toMatchObject({
    batters: [{ dismissal: null }, { dismissal: "run out" }],
    bowlers: [{ legalBalls: 6, runs: 0, wickets: 0, maidens: 1 }],
  });
});

test("chases and new games change teams and clear the innings feed without resetting the cursor", () => {
  const chase: BallEvent = {
    ...ball, innings: 2, seq: 15, over: 1,
    score: { runs: 4, wickets: 0, legalBalls: 1, target: 21 },
  };
  const before = initialFeed({ ...snapshot, seq: 14, score: ball.score }, [ball]);
  const after = advanceFeed(before, chase)!;
  expect(after).toMatchObject({ battingTeam: "Foxes", innings: 2, balls: [chase] });
  expect(after.scorecard).toMatchObject({ 1: { score: ball.score }, 2: { score: chase.score } });
  expect(initialFeed({ ...snapshot, ...after }, [ball, chase])).toEqual(after);
  const next = { ...ball, gameId: "two", seq: 16 };
  expect(advanceFeed(after, next)?.scorecard).toEqual(before.scorecard);
  expect(advanceFeed(after, next)).toMatchObject({
    battingTeam: "Hawks", bowlingTeam: "Foxes", gameId: "two", seq: 16, balls: [next],
  });
});

test("the viewer resumes at the last applied ball and never counts a replay twice", () => {
  const start = initialFeed(snapshot, []);
  expect(advanceFeed(start, { ...ball, seq: 15 })).toBeNull();
  expect(advanceFeed(start, { ...ball, matchId: "other" })).toEqual(start);
  expect(advanceFeed(start, {
    type: "commentary", matchId: "demo", ballSeq: 14, text: "Four",
  })).toEqual(start);
  const played = advanceFeed(start, ball)!;
  expect(advanceFeed(played, ball)).toMatchObject({
    seq: 14, score: { runs: 20 }, balls: [ball],
  });
});

test("delayed history merges with live lines by sequence and stays bounded", () => {
  const latest = { type: "commentary" as const, matchId: "demo", ballSeq: 41, text: "Four!" };
  const current = mergeCommentary({}, [latest]);
  const older = Array.from({ length: 40 }, (_, i) => ({ ...latest, ballSeq: i + 1, text: "No run." }));
  const merged = mergeCommentary(current, older);
  expect(merged[41]).toBe("Four!");
  expect(merged[40]).toBe("No run.");
  expect(merged[5]).toBeUndefined();
  expect(Object.keys(merged)).toHaveLength(36);
});

test("gap, silence and offline cleanup retire sockets and resume at the applied ball", () => {
  const applied = { current: initialFeed(snapshot, []) };
  const updates: number[] = [];
  const sockets: WebSocket[] = [];
  const timers = new Map<number, { run: () => void; ms: number }>();
  let id = 0;
  const start = () => connectFeed(applied, feed => updates.push(feed.seq), () => {}, {
    location: { href: "https://example.test/" },
    open(url) {
      const ws = { url: url.href, close() {} } as WebSocket;
      sockets.push(ws);
      return ws;
    },
    setTimeout(run, ms) {
      timers.set(++id, { run, ms });
      return id;
    },
    clearTimeout(key) { timers.delete(key); },
  });
  function nextTimer() {
    expect(timers.size).toBe(1);
    const [[key, timer]] = timers;
    timers.delete(key);
    return timer;
  }
  const message = (seq: number) => new MessageEvent("message", {
    data: JSON.stringify({ ...ball, seq }),
  });
  const stop = start();
  const late = sockets[0].onmessage!.bind(sockets[0]);
  late(message(14));
  late(message(14));
  late(message(16));
  late(message(15));
  expect(updates).toEqual([14]);
  const retry = nextTimer();
  expect(retry.ms).toBeWithin(375, 626);
  retry.run();
  expect(sockets[1].url).toBe("wss://example.test/ws?matchId=demo&since=14");
  const watchdog = nextTimer();
  expect(watchdog.ms).toBe(15_000);
  watchdog.run();
  const queued = nextTimer();
  expect(queued.ms).toBeWithin(750, 1251);
  stop();
  queued.run();
  expect(sockets).toHaveLength(2);
  const offline = start();
  expect(sockets[2].url).toBe(sockets[1].url);
  sockets[2].onmessage!(message(15));
  expect(updates).toEqual([14, 15]);
  offline();
  expect(timers.size).toBe(0);
});

test("only fresh deliveries after socket open cue the viewer, once per sequence", () => {
  const ws = { close() {} } as WebSocket;
  const cues: number[] = [];
  const applied = { current: initialFeed(snapshot, []) };
  let now = Date.parse(ball.timestamp);
  const stop = connectFeed(applied, (feed, live) => {
    if (live) cues.push(feed.seq);
  }, () => {}, {
    location: { href: "https://example.test" }, open: () => ws,
    setTimeout: () => 1, clearTimeout() {}, now: () => now,
  });
  ws.onopen!(new Event("open"));
  function deliver(seq: number, at: number) {
    ws.onmessage!(new MessageEvent("message", {
      data: JSON.stringify({ ...ball, seq, timestamp: new Date(at).toISOString() }),
    }));
  }
  now += 100;
  deliver(14, now - 200);
  deliver(15, now - 101);
  deliver(16, now);
  deliver(16, now);
  now += 5000;
  deliver(17, now - 4500);
  deliver(18, now);
  expect(applied.current.seq).toBe(18);
  expect(cues).toEqual([16, 18]);
  stop();
});
