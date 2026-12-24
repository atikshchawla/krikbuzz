import { expect, test } from "bun:test";
import { productionServer } from "./server";

const url = productionServer({ GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "", GOOGLE_REDIRECT_URI: "" });

test("the standalone login page offers email sign-in without a database", async () => {
  const response = await fetch(url("/login?panel=chat"));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html.includes('autocomplete="current-password"') || html.includes('autoComplete="current-password"')).toBe(true);
  expect(html.includes("Create account")).toBe(true);
  expect(html.includes("Continue with Google")).toBe(false);
  for (const path of ["/api/auth/google/start", "/api/auth/callback/google", "/api/auth/google/callback"]) {
    const result = await fetch(url(path), { redirect: "manual" });
    expect(result.status).toBe(404);
    expect(await result.json()).toEqual({ error: "Google sign-in is unavailable." });
    expect(result.headers.get("cache-control")).toContain("no-store");
  }
});

test("auth routes reject malformed JSON and missing sessions without caching", async () => {
  for (const path of ["signup", "login"]) {
    const response = await fetch(url("/api/auth/" + path), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{",
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }
  expect((await fetch(url("/api/auth/session"))).status).toBe(401);
  expect((await fetch(url("/api/auth/logout"), { method: "POST" })).status).toBe(401);
});
