import { readConfig } from "../lib/server/config";
import { startRuntime } from "./start";

const { PORT } = readConfig(process.env);
const runtime = await startRuntime({ port: PORT });
console.log(JSON.stringify({ port: runtime.port, gatewayRss: process.memoryUsage.rss() }));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    void runtime.stop().catch(() => {
      console.error("Runtime shutdown failed");
      process.exitCode = 1;
    });
  });
}
