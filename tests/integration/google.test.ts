import { afterAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { GET as start } from "@/app/api/auth/google/start/route";
import { GET as callback } from "@/app/api/auth/callback/google/route";
import { GET as session } from "@/app/api/auth/session/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { testDatabase } from "./database";

testDatabase();
const origin = "https://match.test";
const settings = {
  GOOGLE_CLIENT_ID: "test-client",
  GOOGLE_CLIENT_SECRET: "test-secret",
  GOOGLE_REDIRECT_URI: origin + "/api/auth/callback/google",
  SESSION_SECRET: crypto.randomUUID(),
};
const previous = new Map(Object.keys(settings).map(key => [key, process.env[key]]));
Object.assign(process.env, settings);
afterAll(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const keys = await generateKeyPair("RS256");
const publicKey = { ...await exportJWK(keys.publicKey), kid: "google-test", alg: "RS256" };
const fan = { sub: crypto.randomUUID(), name: "Asha", email: "Fan@Example.test", email_verified: true };

async function signIn(claims: Record<string, unknown> = {}, panel = "chat", signer = keys.privateKey) {
  const startResponse = await start(new Request(origin + "/api/auth/google/start?panel=" + panel));
  const params = new URL(startResponse.headers.get("location")!).searchParams;
  const cookie = startResponse.headers.get("set-cookie")!.split(";")[0];
  const code = crypto.randomUUID();
  const token = await new SignJWT({
    ...fan, nonce: params.get("nonce"), iss: "https://accounts.google.com",
    aud: settings.GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 3600, ...claims,
  }).setProtectedHeader({ alg: "RS256", kid: publicKey.kid }).setIssuedAt().sign(signer);

  const realFetch = globalThis.fetch;
  let exchange: Request | undefined;
  globalThis.fetch = (async (input, init) => {
    const req = new Request(input, init);
    if (req.url === "https://www.googleapis.com/oauth2/v3/certs") {
      return Response.json({ keys: [publicKey] });
    }
    exchange = req;
    return Response.json({ id_token: token, token_type: "Bearer", access_token: "ignored" });
  }) as typeof fetch;
  try {
    const url = settings.GOOGLE_REDIRECT_URI + "?state=" + params.get("state") + "&code=" + code;
    const response = await callback(new Request(url, { headers: { cookie } }));
    expect(exchange?.url).toBe("https://oauth2.googleapis.com/token");
    expect(exchange!.method).toBe("POST");
    const body = new URLSearchParams(await exchange!.text());
    expect(Object.fromEntries(body)).toMatchObject({
      code, grant_type: "authorization_code", client_id: settings.GOOGLE_CLIENT_ID,
      client_secret: settings.GOOGLE_CLIENT_SECRET, redirect_uri: settings.GOOGLE_REDIRECT_URI,
    });
    expect(createHash("sha256").update(body.get("code_verifier")!).digest("base64url"))
      .toBe(params.get("code_challenge")!);
    return response;
  } finally {
    globalThis.fetch = realFetch;
  }
}

async function currentUser(response: Response) {
  const cookies = response.headers.getSetCookie();
  expect(cookies.some(c => c.includes("Max-Age=0"))).toBe(true);
  const cookie = cookies.find(c => c.startsWith("__Host-krikbuzz="))!.split(";")[0];
  const current = await session(new Request(origin + "/api/auth/session", { headers: { cookie } }));
  expect(current.status).toBe(200);
  return (await current.json()).user;
}

test("a verified Google fan resumes the selected panel with a normal browser session", async () => {
  const response = await signIn({ role: "admin" });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/?panel=chat");
  expect(await response.text()).toBe("");
  expect(await currentUser(response)).toEqual({
    id: expect.any(String), name: "Asha", email: "fan@example.test", role: "fan",
  });
});

test("only the original Google subject can reopen an account, even after an email change", async () => {
  const sub = crypto.randomUUID();
  const email = "original@example.test";
  const first = await currentUser(await signIn({ sub, email }));
  const second = await signIn({ sub, email: "renamed@example.test" }, "//untrusted.test");
  expect(second.headers.get("location")).toBe("/");
  expect(await currentUser(second)).toEqual(first);
  const stranger = await signIn({ sub: crypto.randomUUID(), email });
  expect(stranger.headers.get("location")).toBe("/login?google=conflict&panel=chat");
  expect(stranger.headers.getSetCookie()).toHaveLength(1);
});

test("a matching verified email never signs in or links a password account", async () => {
  const email = "password@example.test";
  const account = await signup(new Request(origin + "/api/auth/signup", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Asha", email, password: crypto.randomUUID() }),
  }));
  expect(account.status).toBe(200);
  const sub = crypto.randomUUID();
  const collision = await signIn({ sub, email: email.toUpperCase() });
  expect(collision.headers.get("location")).toBe("/login?google=conflict&panel=chat");
  expect(collision.headers.getSetCookie()).toHaveLength(1);
  const independent = await currentUser(await signIn({ sub, email: "different@example.test" }));
  expect(independent.id).not.toBe((await account.json()).user.id);
});

test("Google sign-in rejects untrusted signatures and invalid identity claims", async () => {
  const other = await generateKeyPair("RS256");
  const forged = await signIn({}, "ask", other.privateKey);
  expect(forged.headers.get("location")).toBe("/login?google=failed&panel=ask");
  expect(forged.headers.getSetCookie()).toHaveLength(1);
  for (const claims of [
    { iss: "https://other.test" }, { aud: "other" }, { azp: "other" }, { exp: 0 },
    { nonce: "other" }, { email_verified: false }, { email_verified: "true" },
    { sub: "" }, { email: "invalid" },
  ]) {
    const result = await signIn(claims);
    expect(result.headers.get("location"), JSON.stringify(claims)).toBe("/login?google=failed&panel=chat");
    expect(result.headers.getSetCookie()).toHaveLength(1);
  }
});
