import { expect, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { parseSubscription, vapidDetails } from "@/lib/server/push";

const pair = createECDH("prime256v1");
const p256dh = pair.generateKeys().toString("base64url");
const auth = randomBytes(16).toString("base64url");
const endpoint = "https://fcm.googleapis.com/fcm/send/token";
const subscription = { endpoint, keys: { p256dh, auth } };

test("accepts only canonical provider URLs and usable Web Push keys", () => {
  expect(parseSubscription(subscription)).toEqual({ endpoint, p256dh, auth });
  for (const url of [
    "http://fcm.googleapis.com/fcm/send/x", "https://localhost/x",
    "https://fcm.googleapis.com.evil.test/fcm/send/x", "https://user@fcm.googleapis.com/fcm/send/x",
    "https://fcm.googleapis.com:8443/fcm/send/x", endpoint + "#fragment", endpoint + "/../token",
  ]) expect(parseSubscription({ ...subscription, endpoint: url })).toBeNull();
  for (const keys of [null, {}, { auth, p256dh: Buffer.alloc(65, 4).toString("base64url") },
    { auth: auth + "=", p256dh }]) expect(parseSubscription({ endpoint, keys })).toBeNull();
});

test("requires paired VAPID keys and the public HTTPS origin", () => {
  const env = { VAPID_PUBLIC_KEY: p256dh, VAPID_PRIVATE_KEY: pair.getPrivateKey().toString("base64url"),
    RENDER_EXTERNAL_URL: "https://krikbuzz.example" };
  expect(vapidDetails(env)?.subject).toBe(env.RENDER_EXTERNAL_URL);
  expect(vapidDetails({ ...env, RENDER_EXTERNAL_URL: "http://localhost" })).toBeUndefined();
  expect(vapidDetails({ ...env, VAPID_PRIVATE_KEY: auth })).toBeUndefined();
});

import { PUT, DELETE } from "@/app/api/push/route";

test("writes require a matching origin and a bounded JSON subscription", async () => {
  for (const method of [PUT, DELETE]) {
    for (const [origin, body, status] of [
      ["", "{}", 403], ["https://other.test", "{}", 403],
      ["https://match.test", "{", 400], ["https://match.test", " ".repeat(4097), 400],
    ] as const) {
      const request = new Request("https://match.test/api/push", {
        method: "PUT", headers: { origin, "content-type": "application/json" }, body,
      });
      expect((await method(request)).status).toBe(status);
    }
  }
});
