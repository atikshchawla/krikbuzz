import { startArchive } from "../lib/server/archive-worker";
import { notifyWicket } from "../lib/server/wicket-delivery";
import { readConfig } from "../lib/server/config";
import { getDb } from "../lib/server/db/client";
import { startRankedSettlement } from "../lib/server/leaderboard";
import { startSimulator } from "../lib/server/simulator";
import { startRuntime } from "./start";
import { startSummaries } from "../lib/server/summary";
import { startCommentary } from "../lib/server/commentary";
import { publishAuxiliary } from "../lib/server/auxiliary";

const { PORT, DATABASE_URL, CLOUDFLARE_ACCOUNT_ID } = readConfig(process.env);
// Let the Next child submit one authorized delivery under this gateway's lease.
const owner = crypto.randomUUID();
process.env.KRIKBUZZ_SIMULATOR_OWNER = owner;
const hints = new EventTarget();
const runtime = await startRuntime({
  port: PORT,
  startSimulator: DATABASE_URL ? async (onBall) => {
    const db = getDb();
    const stop = await startSimulator({
      db, owner, hints,
      onBall(ball) {
        onBall(ball);
        void notifyWicket(db, ball);
      },
    });
    const stopCommentary = CLOUDFLARE_ACCOUNT_ID ? startCommentary(db, publishAuxiliary) : undefined;
    const stopSummaries = CLOUDFLARE_ACCOUNT_ID ? startSummaries(db, publishAuxiliary, hints) : undefined;
    return async () => { await Promise.all([stop(), stopCommentary?.(), stopSummaries?.()]); };
  } : undefined,
});
const stopArchive = DATABASE_URL && process.env.ARCHIVE_ENABLED === "true" ? startArchive(getDb()) : undefined;
const stopSettlement = DATABASE_URL ? startRankedSettlement(getDb(), publishAuxiliary, hints) : undefined;
console.log(JSON.stringify({ port: runtime.port, gatewayRss: process.memoryUsage.rss() }));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    void Promise.all([runtime.stop(), stopSettlement?.(), stopArchive?.()]).catch(() => {
      console.error("Runtime shutdown failed");
      process.exitCode = 1;
    });
  });
}
