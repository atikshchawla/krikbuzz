import { expect, test } from "bun:test";
import { productionServer } from "./server";

const url = productionServer({
  GOOGLE_CLIENT_ID: "mock-client",
  GOOGLE_CLIENT_SECRET: "mock-only-secret",
  GOOGLE_REDIRECT_URI: "https://match.test/api/auth/google/callback",
  SESSION_SECRET: crypto.randomUUID(),
  DATABASE_URL: "mongodb://127.0.0.1:1/unused",
});

test("runtime configuration enables Google sign-in and safe panel retries", async () => {
  const page = await fetch(url("/login?google=cancelled&panel=predictions"));
  const html = await page.text();
  expect(page.status).toBe(200);
  expect(html.includes("Continue with Google")).toBe(true);
  expect(html.includes('href="/api/auth/google/start?panel=predictions"')).toBe(true);
  expect(html.includes("Google sign-in was cancelled")).toBe(true);
  expect(html.includes("mock-only-secret")).toBe(false);
  const result = await fetch(url("/api/auth/google/start"), { redirect: "manual" });
  expect(result.status).toBe(303);
  const target = new URL(result.headers.get("location")!);
  expect(target.searchParams.get("redirect_uri")).toBe("https://match.test/api/auth/google/callback");
  expect(result.headers.get("cache-control")).toContain("no-store");
  const cookie = result.headers.get("set-cookie")!.split(";")[0];
  const callback = url("/api/auth/google/callback");
  callback.searchParams.set("error", "access_denied");
  callback.searchParams.set("state", target.searchParams.get("state")!);
  const cancelled = await fetch(callback, { redirect: "manual", headers: { cookie } });
  expect(cancelled.status).toBe(303);
  expect(cancelled.headers.get("location")).toBe("/login?google=cancelled");
  expect(cancelled.headers.get("set-cookie")).toContain("Max-Age=0");
});
