async function health(origin: string, wake: boolean) {
  const signal = AbortSignal.timeout(wake ? 90_000 : 10_000);
  do {
    const response = await fetch(new URL("/api/health", origin), {
      signal, redirect: "error",
    });
    const boot = response.headers.get("x-runtime-boot");
    const body = await response.text();
    if (response.status === 200 && boot && body === '{"status":"ok"}') return boot;
    // Render can serve a loading page while the sleeping instance starts.
    if (!wake || boot) break;
    await Bun.sleep(2000);
  } while (!signal.aborted);
  throw new Error("Gateway health did not pass");
}

function upgrade(url: URL) {
  return new Promise<string>((resolve, reject) => {
    const ws = new WebSocket(url);
    const timeout = setTimeout(() => {
      reject(new Error("Upgrade timed out"));
      ws.close();
    }, 10_000);
    ws.onclose = ({ code, reason }) => {
      clearTimeout(timeout);
      if (code === 1000 && ["probe-1", "probe-2"].includes(reason)) resolve(reason);
      else reject(new Error("Unexpected probe close"));
    };
    ws.onerror = () => {
      clearTimeout(timeout);
      reject(new Error("Upgrade failed"));
    };
  });
}

export async function probe(origin: string, clients: number, wake = false) {
  const url = new URL(origin);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
    !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new Error("Expected a public HTTPS or loopback HTTP origin");
  }
  if (![2, 50].includes(clients)) throw new Error("Use 2 or 50 clients");
  const start = performance.now();
  const boot = await health(origin, wake);
  const ready = performance.now();
  const ws = new URL("/ws?matchId=demo&since=0", origin);
  ws.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const results = await Promise.all(Array.from({ length: clients }, () => upgrade(ws)));
  const hubs = ["probe-1", "probe-2"].map((id) => results.filter((r) => r === id).length);
  if (hubs.includes(0)) throw new Error("Only one hub responded");
  return {
    boot, hubs, healthMs: Math.round(ready - start),
    upgradeBatchMs: Math.round(performance.now() - ready),
  };
}

if (import.meta.main) {
  try {
    const origin = process.argv[2];
    const clients = process.argv.includes("--50") ? 50 : 2;
    const initial = await probe(origin, clients, true);
    console.log(JSON.stringify(initial));
    if (process.argv.includes("--sleep")) {
      await Bun.sleep(16 * 60_000);
      const resumed = await probe(origin, clients, true);
      console.log(JSON.stringify(resumed));
      if (resumed.boot === initial.boot) throw new Error("No restart observed");
    }
  } catch {
    console.error("Runtime probe failed. Verify origin, health, both hubs and expected restart.");
    process.exitCode = 1;
  }
}
