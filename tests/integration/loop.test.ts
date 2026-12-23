import { expect, test } from "bun:test";
import type { BallEvent } from "@/lib/contracts";
import { readBalls, readMatch } from "@/lib/server/db/match";
import { startSimulator } from "@/lib/server/simulator";
import { testDatabase } from "./database";

const db = testDatabase();

test("the automatic writer publishes committed balls, drains on stop and resumes without backfill", async () => {
  const matchId = "automatic";
  for (const seq of [1, 2]) {
    const published = Promise.withResolvers<BallEvent>();
    const stop = await startSimulator({ db, matchId, onBall: published.resolve });
    try {
      expect((await readMatch(db, matchId)).snapshot.seq).toBe(seq - 1);
      const event = await published.promise;
      expect(event.seq).toBe(seq);
      expect(await readBalls(db, matchId, seq - 1, seq)).toEqual([event]);
    } finally {
      await stop();
    }
    if (seq === 1) await Bun.sleep(2600);
  }
}, 20_000);
