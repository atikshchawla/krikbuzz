import { afterAll, expect, setSystemTime, test } from "bun:test";
import { GET as start } from "@/app/api/auth/google/start/route";
import { GET as callback } from "@/app/api/auth/google/callback/route";

const origin = "https://match.test";
const settings = {
  GOOGLE_CLIENT_ID: "sample-client",
  GOOGLE_CLIENT_SECRET: "sample-secret",
  GOOGLE_REDIRECT_URI: origin + "/api/auth/google/callback",
  SESSION_SECRET: crypto.randomUUID(),
  DATABASE_URL: "mongodb://127.0.0.1:1/unused",
};
const previous = new Map(Object.keys(settings).map(key => [key, process.env[key]]));
Object.assign(process.env, settings);
afterAll(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test("only a matching browser flow can cancel and resume its panel", async () => {
  const response = await start(new Request(origin + "/api/auth/google/start?panel=chat"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const state = new URL(response.headers.get("location")!).searchParams.get("state")!;
  async function cancel(flow: string, value: string) {
    const url = settings.GOOGLE_REDIRECT_URI + "?error=access_denied&state=" + value;
    const result = await callback(new Request(url, { headers: { cookie: flow } }));
    expect(result.status).toBe(303);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(result.headers.get("referrer-policy")).toBe("no-referrer");
    expect(result.headers.getSetCookie()).toHaveLength(1);
    expect(result.headers.get("set-cookie")).toContain("Max-Age=0");
    return result.headers.get("location");
  }
  expect(await cancel(cookie, state)).toBe("/login?google=cancelled&panel=chat");
  expect(await cancel("", state)).toBe("/login?google=failed");
  expect(await cancel(cookie + "bad", state)).toBe("/login?google=failed");
  expect(await cancel(cookie, "wrong")).toBe("/login?google=failed");
  expect(await cancel(cookie, state + "&state=other")).toBe("/login?google=failed");
  try {
    setSystemTime(new Date(Date.now() + 601_000));
    expect(await cancel(cookie, state)).toBe("/login?google=failed");
  } finally {
    setSystemTime();
  }
});

test("invalid state prevents code exchange and provider failures stay private", async () => {
  const response = await start(new Request(origin + "/api/auth/google/start?panel=chat"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const state = new URL(response.headers.get("location")!).searchParams.get("state")!;
  const realFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = Object.assign(async () => {
    attempts++;
    return Response.json({ error: "invalid_grant", error_description: "private" }, { status: 400 });
  }, { preconnect: realFetch.preconnect });
  try {
    const exchange = (value: string) => callback(new Request(
      settings.GOOGLE_REDIRECT_URI + "?code=sample&state=" + value, { headers: { cookie } },
    ));
    expect((await exchange("wrong")).headers.get("location")).toBe("/login?google=failed");
    expect(attempts).toBe(0);
    const failed = await exchange(state);
    expect(attempts).toBe(1);
    expect(failed.headers.get("location")).toBe("/login?google=failed&panel=chat");
    expect(failed.headers.getSetCookie()).toHaveLength(1);
    expect(await failed.text()).toBe("");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("Google start binds a fresh state, nonce and S256 challenge to a short-lived browser cookie", async () => {
  async function begin() {
    const response = await start(new Request(origin + "/api/auth/google/start?panel=ask"));
    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toStartWith("__Host-");
    for (const flag of ["Path=/", "Secure", "HttpOnly", "SameSite=Lax", "Max-Age=600"]) {
      expect(cookie).toContain(flag);
    }
    const url = new URL(response.headers.get("location")!);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.href).not.toContain(settings.GOOGLE_CLIENT_SECRET);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: settings.GOOGLE_CLIENT_ID, redirect_uri: settings.GOOGLE_REDIRECT_URI,
      response_type: "code", scope: "openid email profile", code_challenge_method: "S256",
    });
    return url.searchParams;
  }
  const first = await begin();
  const second = await begin();
  for (const field of ["nonce", "state", "code_challenge"]) {
    expect(first.get(field)).toMatch(/^[\w-]{43}$/);
    expect(first.get(field)).not.toBe(second.get(field));
  }
});
