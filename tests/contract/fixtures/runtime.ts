import { startRuntime } from "../../../runtime/start";
import { getDb } from "../../../lib/server/db/client";
import { startSimulator } from "../../../lib/server/simulator";

let owners = 0;
const runtime = await startRuntime({
  port: 0,
  host: "127.0.0.1",
  async startSimulator(onBall) {
    owners++;
    const stop = await startSimulator({ db: getDb(), owner: process.env.KRIKBUZZ_SIMULATOR_OWNER, onBall });
    return async () => {
      await stop();
      owners--;
    };
  },
});
if (owners !== 1) throw new Error("Expected one owner at startup");
console.log(`http://127.0.0.1:${runtime.port}`);
process.stdin.resume().on("end", async () => {
  await Promise.all([runtime.stop(), runtime.stop()]);
  if (owners !== 0) throw new Error("Expected one cleanup at shutdown");
});
