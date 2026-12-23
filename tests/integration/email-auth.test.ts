import { afterAll, expect, test } from "bun:test";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as login } from "@/app/api/auth/login/route";
import type { AuthResponse } from "@/lib/contracts";
import { requireAdmin, requireUser } from "@/lib/server/auth";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as currentSession } from "@/app/api/auth/session/route";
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

function bearer(token: string) {
  return post({}, { authorization: "Bearer " + token });
}

function status(result: AuthResponse["user"] | Response) {
  return result instanceof Response ? result.status : 200;
}

test("the simulator guard denies guests, invalid and expired sessions, and authenticated fans", async () => {
  expect(status(await requireAdmin(post({})))).toBe(401);
  expect(status(await requireAdmin(bearer(crypto.randomUUID())))).toBe(401);
  const { token, user } = await (await signup(post(fan()))).json() as AuthResponse;
  expect(await requireUser(bearer(token))).toEqual(user);
  expect(status(await requireAdmin(bearer(token)))).toBe(403);
  await db.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
  expect(status(await requireUser(bearer(token)))).toBe(401);
});

test("only same-origin browser writes can establish or use the session cookie", async () => {
  const origin = "https://match.test";
  const input = fan();
  const foreign = { origin: "https://other.test" };
  expect((await signup(post(input, foreign))).status).toBe(403);
  expect((await login(post(input, foreign))).status).toBe(403);
  expect((await signup(post(input, { "content-type": "text/plain" }))).status).toBe(415);
  const response = await signup(post(input, { origin }));
  const header = response.headers.get("set-cookie") ?? "";
  for (const flag of ["HttpOnly", "SameSite=Lax", "Secure", "Path=/", "Expires="]) {
    expect(header.includes(flag)).toBe(true);
  }
  const cookie = header.split(";")[0];
  const { user } = await response.json() as AuthResponse;
  expect(await requireUser(post({}, { origin, cookie }))).toEqual(user);
  expect(status(await requireUser(post({}, { cookie })))).toBe(403);
  expect(status(await requireUser(post({}, { ...foreign, cookie })))).toBe(403);
  expect(status(await requireUser(post({}, { origin, cookie, authorization: "Bearer invalid" })))).toBe(401);
});

test("logout revokes one session across browser and bearer access", async () => {
  const input = fan();
  const first = await (await signup(post(input))).json() as AuthResponse;
  const response = await login(post(input));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const { token } = await response.json() as AuthResponse;
  const request = new Request("https://match.test/api/auth/session", { headers: { cookie } });
  const active = await currentSession(request);
  expect(await active.json()).toEqual({ user: first.user });
  expect(active.headers.get("cache-control")).toBe("no-store");
  const result = await logout(post({}, { cookie, origin: "https://match.test" }));
  expect(result.status).toBe(204);
  expect(result.headers.get("set-cookie")?.includes("1970")).toBe(true);
  expect((await currentSession(request)).status).toBe(401);
  expect(status(await requireUser(bearer(token)))).toBe(401);
  expect(status(await requireUser(bearer(first.token)))).toBe(200);
});

test("the admin command creates a new admin and cannot promote an existing fan", async () => {
  function provision(input: ReturnType<typeof fan>) {
    const child = Bun.spawnSync(["bun", "scripts/provision-admin.ts"], {
      stdin: Buffer.from(JSON.stringify(input)),
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = child.stdout.toString() + child.stderr.toString();
    expect(output.includes(input.password) || output.includes(input.email)).toBe(false);
    return child.exitCode;
  }
  const admin = fan();
  expect(provision(admin)).toBe(0);
  const { token } = await (await login(post(admin))).json() as AuthResponse;
  expect(status(await requireAdmin(bearer(token)))).toBe(200);
  const existing = fan();
  const signedUp = await (await signup(post(existing))).json() as AuthResponse;
  expect(provision({ ...existing, email: existing.email.toUpperCase() })).toBe(1);
  expect(status(await requireAdmin(bearer(signedUp.token)))).toBe(403);
});
