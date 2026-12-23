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
