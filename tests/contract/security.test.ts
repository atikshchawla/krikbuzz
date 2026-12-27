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
