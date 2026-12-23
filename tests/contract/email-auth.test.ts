import { expect, test } from "bun:test";
import { productionServer } from "./server";

const url = productionServer();

test("the standalone login page offers email sign-in without a database", async () => {
  const response = await fetch(url("/login?panel=chat"));
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html.includes('autocomplete="current-password"') || html.includes('autoComplete="current-password"')).toBe(true);
  expect(html.includes("Create account")).toBe(true);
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
