import { readConfig } from "../lib/server/config";
import { getDb } from "../lib/server/db/client";
import { startSimulator } from "../lib/server/simulator";
import { startRuntime } from "./start";

const { PORT, DATABASE_URL } = readConfig(process.env);
// Let the Next child submit one authorized delivery under this gateway's lease.
const owner = crypto.randomUUID();
process.env.KRIKBUZZ_SIMULATOR_OWNER = owner;
const runtime = await startRuntime({
  port: PORT,
  startSimulator: DATABASE_URL ? (onBall) => startSimulator({ db: getDb(), owner, onBall }) : undefined,
});
console.log(JSON.stringify({ port: runtime.port, gatewayRss: process.memoryUsage.rss() }));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    void runtime.stop().catch(() => {
      console.error("Runtime shutdown failed");
      process.exitCode = 1;
    });
  });
}
