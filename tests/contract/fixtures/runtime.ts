import { startRuntime } from "../../../runtime/start";
import { getDb } from "../../../lib/server/db/client";
import { startSimulator } from "../../../lib/server/simulator";
import { publishAuxiliary } from "../../../lib/server/auxiliary";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { startCommentary } from "../../../lib/server/commentary";
import { startRankedSettlement } from "../../../lib/server/leaderboard";

let owners = 0;
const runtime = await startRuntime({
  port: 0,
  host: "127.0.0.1",
  async startSimulator(onBall) {
    owners++;
    const stop = await startSimulator({ db: getDb(), owner: process.env.KRIKBUZZ_SIMULATOR_OWNER, onBall });
    const stopLines = process.env.TEST_SLOW_MODEL === "1"
      ? startCommentary(getDb(), publishAuxiliary, async ({ prompt }) => {
          await delay(3200);
          const inputs: { id: number; alternatives: string[] }[] = JSON.parse(prompt);
          return JSON.stringify(inputs.map(({ id, alternatives }) => ({ id, text: alternatives[0] })));
        })
      : undefined;
    return async () => {
      await Promise.all([stop(), stopLines?.()]);
      owners--;
    };
  },
});
const stopSettlement = startRankedSettlement(getDb(), publishAuxiliary);
if (owners !== 1) throw new Error("Expected one owner at startup");
console.log(`http://127.0.0.1:${runtime.port}`);
createInterface({ input: process.stdin }).on("line", (line) => {
  for (const event of JSON.parse(line)) publishAuxiliary(event);
});
process.stdin.resume().on("end", async () => {
  await Promise.all([runtime.stop(), runtime.stop(), stopSettlement()]);
  if (owners !== 0) throw new Error("Expected one cleanup at shutdown");
});
