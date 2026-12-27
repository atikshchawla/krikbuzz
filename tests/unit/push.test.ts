import { expect, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { parseSubscription, vapidDetails } from "@/lib/server/push";
import { PUT, DELETE } from "@/app/api/push/route";
import type { PrismaClient } from "@prisma/client";
import type { BallEvent } from "@/lib/contracts";
import { dispatchWicket } from "@/lib/server/wicket-delivery";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const pair = createECDH("prime256v1");
const p256dh = pair.generateKeys().toString("base64url");
const privateKey = Buffer.from(pair.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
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
  const env = { VAPID_PUBLIC_KEY: p256dh, VAPID_PRIVATE_KEY: privateKey,
    RENDER_EXTERNAL_URL: "https://krikbuzz.example" };
  expect(vapidDetails(env)?.subject).toBe(env.RENDER_EXTERNAL_URL);
  expect(vapidDetails({ ...env, RENDER_EXTERNAL_URL: "http://localhost" })).toBeUndefined();
  expect(vapidDetails({ ...env, VAPID_PRIVATE_KEY: auth })).toBeUndefined();
});


test("writes require a matching origin and a bounded JSON subscription", async () => {
  for (const [method, handle] of Object.entries({ PUT, DELETE })) {
    for (const [origin, body, status] of [
      ["", "{}", 403], ["https://other.test", "{}", 403],
      ["https://match.test", "{", 400], ["https://match.test", " ".repeat(4097), 413],
    ] as const) {
      const request = new Request("https://match.test/api/push", {
        method, headers: { origin, "content-type": "application/json" }, body,
      });
      expect((await handle(request)).status).toBe(status);
    }
  }
});


test("only fresh wickets send once per device, with encrypted requests and no redirects", async () => {
  const claims = new Set<string>();
  const deleted: string[] = [];
  const sent: string[] = [];
  const now = new Date();
  const rows = ["ok", "gone", "busy", "bad"].map((id) => ({
    id, endpoint: id === "bad" ? "https://localhost/" : endpoint + id, p256dh, auth,
  }));
  const db = {
    pushSubscription: {
      findMany: async ({ where }: { where: object }) => {
        expect(where).toMatchObject({ matchId: "demo", wickets: true, subscribedAt: { lte: now } });
        return rows;
      },
      deleteMany: async ({ where }: { where: { id: string } }) => deleted.push(where.id),
    },
    pushDelivery: {
      create: async ({ data }: { data: { subscriptionId: string } }) => {
        expect(data).toMatchObject({ matchId: "demo", seq: 7 });
        if (claims.has(data.subscriptionId)) throw Object.assign(new Error(), { code: "P2002" });
        claims.add(data.subscriptionId);
        return { id: data.subscriptionId };
      },
      update: async ({ where }: { where: { id: string } }) => sent.push(where.id),
    },
  } as unknown as PrismaClient;
  const ball = { matchId: "demo", timestamp: now.toISOString(), seq: 7,
    wicket: { player: "Ali", kind: "caught" }, score: { runs: 42, wickets: 2 } } as BallEvent;
  const calls: RequestInit[] = [];
  const send = async (url: string, init: RequestInit) => {
    calls.push(init);
    return new Response(null, { status: url.endsWith("gone") ? 410 : url.endsWith("busy") ? 503 : 201 });
  };
  const config = { publicKey: p256dh, privateKey,
    subject: "https://krikbuzz.example" };
  await dispatchWicket(db, { ...ball, wicket: null }, config, send);
  await dispatchWicket(db, { ...ball, timestamp: new Date(0).toISOString() }, config, send);
  expect(calls).toHaveLength(0);
  await Promise.all([dispatchWicket(db, ball, config, send), dispatchWicket(db, ball, config, send)]);
  expect(calls).toHaveLength(3);
  expect(calls[0].redirect).toBe("error");
  expect(new Headers(calls[0].headers).get("content-encoding")).toBe("aes128gcm");
  expect(Buffer.from(calls[0].body as Uint8Array).includes("Ali")).toBeFalse();
  expect(deleted).toEqual(["gone"]);
  expect(sent).toEqual(["ok"]);
});


test("worker shows a fresh wicket with a stable tag and opens only the match", async () => {
  const handlers: Record<string, (event: object) => void> = {};
  const shown: NotificationOptions[] = [];
  const opened: string[] = [];
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL, self: {
      location: { origin: "https://match.test" },
      addEventListener(name: string, fn: typeof handlers[string]) { handlers[name] = fn; },
      registration: { showNotification: async (_: string, options: NotificationOptions) => shown.push(options) },
      clients: { matchAll: async () => [], openWindow: async (url: string) => opened.push(url) },
    },
  });
  const payload = { body: "Ali caught · 42/2", seq: 7, timestamp: Date.now(), url: "https://other.test" };
  let work;
  function waitUntil(promise: Promise<void>) { work = promise; }
  handlers.push({ data: { json: () => ({ ...payload, timestamp: 0 }) }, waitUntil });
  await work;
  expect(shown).toHaveLength(0);
  handlers.push({ data: { json: () => payload }, waitUntil });
  await work;
  expect(shown).toMatchObject([{ tag: "wicket-demo-7", body: payload.body }]);
  handlers.notificationclick({ notification: { close() {} }, waitUntil });
  await work;
  expect(opened).toEqual(["/"]);
});
