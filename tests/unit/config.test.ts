import { expect, test } from "bun:test";
import { readConfig } from "@/lib/server/config";

test("a fresh checkout runs without credentials and ignores unrelated variables", () => {
  expect(readConfig({ PATH: "ignored", DATABASE_URL: "" })).toEqual({
    PORT: 3000,
  });
});

test.each(["0", "65536", "3.5", "-1", "1e3", "invalid"])(
  "rejects port %s without echoing the value",
  (PORT) => {
    expect(() => readConfig({ PORT })).toThrow(/^Invalid PORT$/);
  },
);

test("accepts a named MongoDB database and a TLS Redis endpoint", () => {
  const config = {
    DATABASE_URL: "mongodb+srv://cluster.example.test/demo?retryWrites=true",
    REDIS_URL: "rediss://cache.example.test:6379",
  };
  expect(readConfig({ PORT: "8080", ...config })).toEqual({ PORT: 8080, ...config });
});

test.each([
  ["DATABASE_URL", "mongodb://localhost/"],
  ["DATABASE_URL", "https://example.test/demo"],
  ["DATABASE_URL", "mongodb+srv://cluster.example.test/a/b"],
  ["REDIS_URL", "rediss:///"],
  ["REDIS_URL", "redis://cache.example.test"],
  ["REDIS_URL", "malformed"],
])("rejects invalid %s with only its name", (key, value) => {
  expect(() => readConfig({ [key]: value })).toThrow(new RegExp(`^Invalid ${key}$`));
});

test.each([
  ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  ["GOOGLE_CLIENT_SECRET", "GOOGLE_CLIENT_ID"],
  ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
  ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"],
  ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"],
  ["VAPID_PRIVATE_KEY", "VAPID_PUBLIC_KEY"],
])("requires the companion setting for %s", (key, missing) => {
  expect(() => readConfig({ [key]: "example" })).toThrow(`Missing ${missing}`);
});

test("rejects a short session secret", () => {
  expect(() => readConfig({ SESSION_SECRET: "short" })).toThrow(/^Invalid SESSION_SECRET$/);
});

test.each(["/api/auth/callback/google", "/api/auth/google/callback"])(
  "Google accepts only the exact %s URI on HTTPS or HTTP localhost",
  (path) => {
    const client = { GOOGLE_CLIENT_ID: "client", GOOGLE_CLIENT_SECRET: "secret" };
    expect(() => readConfig(client)).toThrow("Missing GOOGLE_REDIRECT_URI");
    for (const origin of ["https://match.test", "http://localhost:3000"]) {
      const settings = { ...client, GOOGLE_REDIRECT_URI: origin + path };
      expect(readConfig(settings)).toMatchObject(settings);
    }
    const callback = "https://match.test" + path;
    for (const uri of [
      "bad", "http://match.test" + path, "https://user@match.test" + path,
      "https://match.test/other", "https://match.test/extra/.." + path,
      callback + "/", callback + "?panel=chat", callback + "#fragment",
    ]) {
      expect(() => readConfig({ ...client, GOOGLE_REDIRECT_URI: uri })).toThrow(/^Invalid GOOGLE_REDIRECT_URI$/);
    }
  },
);

test("plaintext Redis is restricted to a port on IPv4 loopback for local tests", () => {
  const REDIS_URL = "redis://127.0.0.1:6379";
  expect(readConfig({ REDIS_URL }).REDIS_URL).toBe(REDIS_URL);
  for (const remote of ["redis://127.0.0.1:6379@example.test", "redis://127.0.0.1.example.test:6379"]) {
    expect(() => readConfig({ REDIS_URL: remote })).toThrow("Invalid REDIS_URL");
  }
});
