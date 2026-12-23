import { afterAll, expect, test } from "bun:test";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as login } from "@/app/api/auth/login/route";
import type { AuthResponse } from "@/lib/contracts";
import { testDatabase } from "./database";

const db = testDatabase();
const previousSecret = process.env.SESSION_SECRET;
process.env.SESSION_SECRET = crypto.randomUUID();
afterAll(() => {
  if (previousSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previousSecret;
});

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://match.test/api/auth", {
    method: "POST",
    headers: { "content-type": "application/json", host: "match.test", ...headers },
    body: JSON.stringify(body),
  });
}

function fan() {
  return { name: "Asha", email: crypto.randomUUID() + "@example.test", password: crypto.randomUUID() };
}

test("signup normalizes email and returns only a public fan even with a supplied role", async () => {
  const input = fan();
  const response = await signup(post({ ...input, email: " " + input.email.toUpperCase() + " ", role: "admin" }));
  expect(response.ok).toBe(true);
  const { token, user } = await response.json() as AuthResponse;
  expect(typeof token === "string" && token.length >= 32).toBe(true);
  expect(user).toEqual({ id: expect.any(String), email: input.email, name: "Asha", role: "fan" });
  expect(response.headers.get("cache-control")).toBe("no-store");
});

test("signup rejects malformed input and duplicate normalized emails", async () => {
  const input = fan();
  for (const invalid of [null, { ...input, email: "bad" }, { ...input, name: " " }, { ...input, password: "short" }]) {
    expect((await signup(post(invalid))).status).toBe(400);
  }
  expect((await signup(post(input))).ok).toBe(true);
  expect((await signup(post({ ...input, email: input.email.toUpperCase() }))).status).toBe(409);
});

test("login verifies credentials and issues a fresh session without returning a password hash", async () => {
  const input = fan();
  const first = await (await signup(post(input))).json() as AuthResponse;
  const email = input.email.toUpperCase();
  const wrong = await login(post({ email, password: crypto.randomUUID() }));
  expect(wrong.status).toBe(401);
  const missing = await login(post(fan()));
  expect(missing.status).toBe(401);
  expect(await missing.text()).toBe(await wrong.text());
  const response = await login(post({ email, password: input.password }));
  expect(response.status).toBe(200);
  const second = await response.json() as AuthResponse;
  expect(second.user).toEqual(first.user);
  expect(Boolean(second.token) && second.token !== first.token).toBe(true);
});
