import { expect, test } from "bun:test";
import { testDatabase } from "../integration/database";
import { deliver } from "@/lib/server/simulator";
import { archiveNext } from "@/lib/server/archive-worker";
import { archiveGame, restoreGame } from "@/lib/server/db/archive";
import { readBalls } from "@/lib/server/db/match";
import { readArchivedGame, readHistory } from "@/lib/server/db/history";
import { GET as over } from "@/app/api/matches/[id]/overs/[over]/route";
import { GET as replay } from "@/app/api/matches/[id]/balls/route";
import { createFeed, type FeedMessage } from "@/runtime/feed";

const db = testDatabase();

test("demo archives replace only finished work and restore the original Mongo documents", async () => {
  const games = [];
  for (let n = 0; n < 8; n++) {
    if (n === 1) {
      for (let i = 0; i < 239; i++) await deliver(db, "demo", "archive", {});
      games.push((await deliver(db, "demo", "archive", {}))!.gameId);
      continue;
    }
    for (let i = 0; i < 10; i++) await deliver(db, "demo", "archive", { dismissal: "bowled" });
    games.push((await deliver(db, "demo", "archive", { batRuns: 4 }))!.gameId);
  }
  const gameId = games[0];
  const ball = await db.ball.findFirstOrThrow({ where: { gameId } });
  await db.commentary.create({ data: { ballId: ball.id, text: "Out! 🏏", model: "fixture" } });
  expect(await archiveGame(db, gameId, true)).toMatchObject({ status: "pending" });
  await db.job.updateMany({ data: { completedAt: new Date() } });
  for (const id of games.slice(-5)) expect(await archiveGame(db, id, true)).toMatchObject({ status: "protected" });
  const originals = () => Promise.all([db.ball, db.job, db.commentary].map(model =>
    model.findRaw({ options: { sort: { _id: 1 } } })));
  const all = await readBalls(db, "demo", 0, 317);
  const history = await readHistory(db, "demo");
  const card = await readArchivedGame(db, "demo", gameId);
  const getOver = async () => (await over(new Request("http://localhost/?innings=1&gameId=" + gameId),
    { params: Promise.resolve({ id: "demo", over: "1" }) })).json();
  const originalOver = await getOver();
  const before = await originals();
  const preview = await Bun.$`bun --no-env-file scripts/archive.ts ${gameId}`.quiet();
  expect(preview.json()).toMatchObject({ status: "ready", balls: 11 });
  expect(await originals()).toEqual(before);
  const attempts = await Promise.allSettled([archiveGame(db, gameId, true), archiveGame(db, gameId, true)]);
  expect(attempts.filter(a => a.status === "fulfilled" && a.value.status === "archived")).toHaveLength(1);
  expect(await archiveGame(db, gameId, true)).toMatchObject({ status: "exists" });
  expect(await db.ball.count({ where: { gameId } })).toBe(0);
  expect(await db.job.count({ where: { sourceId: ball.id } })).toBe(0);
  await archiveGame(db, games[2], true);
  for (const [since, through] of [[0, 317], [0, 1], [10, 11], [11, 12], [9, 24], [251, 262], [261, 263], [262, 262]]) {
    expect(await readBalls(db, "demo", since, through)).toEqual(all.slice(since, through));
  }
  const feed = createFeed();
  const messages: FeedMessage[] = [];
  const send = (message: FeedMessage) => messages.push(message);
  try {
    await feed.receive(send, { type: "watch", matchId: "demo" });
    await feed.receive(send, { type: "read", matchId: "demo", since: 250, through: 263 });
    expect(messages.at(-1)).toEqual({ type: "page", matchId: "demo", balls: all.slice(250, 263) });
  } finally {
    feed.stop();
  }
  const response = await replay(new Request("http://localhost/?since=10"), { params: Promise.resolve({ id: "demo" }) });
  expect(await response.json()).toEqual({ balls: all.slice(10) });
  expect(await readHistory(db, "demo")).toEqual(history);
  expect(await readArchivedGame(db, "demo", gameId)).toEqual(card);
  expect(await getOver()).toEqual(originalOver);
  await restoreGame(db, games[2]);
  const where = { gameId };
  const saved = await db.gameArchive.findUniqueOrThrow({ where });
  expect(saved.payload.byteLength).toBeLessThan(preview.json().bytes);
  await db.gameArchive.update({ where, data: { digest: "bad" } });
  await expect(readBalls(db, "demo", 0, 1)).rejects.toThrow("checksum");
  await expect(restoreGame(db, gameId)).rejects.toThrow("checksum");
  await db.gameArchive.update({ where, data: { digest: saved.digest } });
  // Reject the second collection after Ball inserts to prove transaction rollback.
  const conflict = await db.commentary.create({ data: { ballId: ball.id, model: "fixture", text: "collision" } });
  await expect(restoreGame(db, gameId)).rejects.toThrow();
  expect(await db.ball.count({ where })).toBe(0);
  expect(await readBalls(db, "demo", 0, 11)).toEqual(all.slice(0, 11));
  await db.commentary.delete({ where: { id: conflict.id } });
  const restored = await Bun.$`bun --no-env-file scripts/archive.ts ${gameId} --restore`.quiet();
  expect(restored.json()).toEqual({ status: "restored" });
  expect(await originals()).toEqual(before);

  await db.job.updateMany({ where: { sourceId: ball.id }, data: { leaseOwner: "busy" } });
  const cursor = await archiveNext(db, 0);
  expect(cursor).toBe(11);
  expect(await archiveNext(db, cursor)).toBe(251);
  expect(await db.gameArchive.findMany({ select: { gameId: true } })).toEqual([{ gameId: games[1] }]);
  expect(await readBalls(db, "demo", 0, 317)).toEqual(all);
  await restoreGame(db, games[1]);
  expect(await readBalls(db, "demo", 0, 317)).toEqual(all);
}, 60000);
