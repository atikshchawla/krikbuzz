import { afterAll, beforeAll } from "bun:test";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

// Each suite owns a real production server on an OS-assigned loopback port.
export function productionServer(env: Record<string, string> = {}) {
  let server: ReturnType<typeof spawn>;
  let origin: string;

  beforeAll(async () => {
    const child = spawn(
      "node",
      [require.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", "0"],
      {
        env: { ...process.env, ...env, NODE_ENV: "production" },
        stdio: ["ignore", "pipe", "inherit"],
        windowsHide: true,
      },
    );
    server = child;
    for await (const line of createInterface({ input: child.stdout })) {
      const url = line.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (url) {
        origin = url[0];
        return;
      }
    }
    throw new Error("Could not start Next.js. Run bun run build first.");
  }, 20_000);

  afterAll(() => {
    server?.kill();
  });

  return (path: string) => new URL(path, origin);
}
