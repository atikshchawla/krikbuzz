import { expect, test } from "bun:test";
import { productionServer } from "./server";

const url = productionServer();

test("pages, API and PWA assets share defensive headers without restricting Next scripts", async () => {
  for (const path of ["/", "/login", "/api/health", "/sw.js", "/manifest.webmanifest"]) {
    const response = await fetch(url(path));
    await response.arrayBuffer();
    expect(response.status).toBe(200);
    const { headers } = response;
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(headers.get("permissions-policy")).toBe("camera=(), geolocation=(), microphone=(self), web-share=(self)");
    expect(headers.has("x-powered-by")).toBe(false);
    expect(headers.has("content-security-policy")).toBe(false);
  }
});

const json = { "Content-Type": "application/json" };

async function expectTooLarge(response: Response) {
  expect(response.status).toBe(413);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "Request body too large." });
}

test("auth and push reject oversized JSON while exact limits reach field validation", async () => {
  for (const [path, method, limit] of [
    ["/api/auth/login", "POST", 8192],
    ["/api/auth/signup", "POST", 8192],
    ["/api/push", "POST", 4096],
    ["/api/push", "PUT", 4096],
    ["/api/push", "DELETE", 4096],
  ] as const) {
    const target = url(path);
    const send = (body: string) => fetch(target, { method, headers: { ...json, Origin: target.origin }, body });
    const boundary = "{}".padEnd(limit);
    expect((await send(boundary)).status).toBe(400);
    await expectTooLarge(await send(boundary + " "));
  }
});

test("a chunked login crossing the byte limit gets the same 413", async () => {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      controller.enqueue(encoder.encode('{"padding":"' + "a".repeat(8180)));
      await Bun.sleep(20);
      controller.enqueue(encoder.encode('"}'));
      controller.close();
    },
  });
  await expectTooLarge(await fetch(url("/api/auth/login"), {
    method: "POST", headers: json, body,
  }));
});

test("origin, media type and session checks still precede JSON parsing", async () => {
  const init = { method: "POST", body: " ".repeat(8193) };
  expect((await fetch(url("/api/auth/login"), init)).status).toBe(415);
  expect((await fetch(url("/api/push"), { ...init, headers: json })).status).toBe(403);
  for (const route of ["ask", "chat", "predictions", "simulate"]) {
    const response = await fetch(url("/api/matches/demo/" + route), { ...init, headers: json });
    expect(response.status).toBe(401);
  }
});
