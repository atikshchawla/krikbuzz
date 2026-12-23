import { readConfig } from "../lib/server/config";
import { getDb } from "../lib/server/db/client";
import { startSimulator } from "../lib/server/simulator";
import { startRuntime } from "./start";

const { PORT, DATABASE_URL } = readConfig(process.env);
const runtime = await startRuntime({
  port: PORT,
  startSimulator: DATABASE_URL ? () => startSimulator({ db: getDb() }) : undefined,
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
