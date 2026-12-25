import { expect, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { DELETE, POST, PUT } from "@/app/api/push/route";
import type { BallEvent } from "@/lib/contracts";
import { dispatchWicket } from "@/lib/server/wicket-delivery";
import { testDatabase } from "./database";

const db = testDatabase();

test("opt-in excludes earlier events, survives reload and can be revoked only with matching keys", async () => {
  expect(process.env.DATABASE_URL).toBe(process.env.LOCAL_TEST_DATABASE_URL);
  const key = createECDH("prime256v1");
  const publicKey = key.generateKeys().toString("base64url");
  const privateKey = Buffer.from(key.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
  const subject = "https://match.test";
  const settings = { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, RENDER_EXTERNAL_URL: subject };
  const previous = Object.keys(settings).map((name) => [name, process.env[name]] as const);
  const endpoint = "https://fcm.googleapis.com/fcm/send/" + crypto.randomUUID();
  const auth = randomBytes(16).toString("base64url");
  async function request(method: string, secret = auth) {
    const response = await ({ PUT, POST, DELETE }[method]!)(new Request(subject + "/api/push", {
      method, headers: { origin: subject, "content-type": "application/json" },
      body: JSON.stringify({ endpoint, keys: { auth: secret, p256dh: publicKey } }),
    }));
    expect(response.status).toBe(200);
    return (await response.json()).enabled;
  }
  const wicket = { matchId: "demo", wicket: { player: "Ari", kind: "caught" },
    seq: 12345, score: { runs: 54, wickets: 2 }, timestamp: new Date(Date.now() - 5000).toISOString() } as BallEvent;
  let sends = 0;
  const send = async () => { sends++; return new Response(null, { status: 201 }); };
  const sendBall = (ball: BallEvent) => dispatchWicket(db, ball, { publicKey, privateKey, subject }, send);
  try {
    Object.assign(process.env, settings);
    expect(await request("POST")).toBeFalse();
    expect(await request("PUT")).toBeTrue();
    expect(await request("PUT")).toBeTrue();
    await request("DELETE", randomBytes(16).toString("base64url"));
    expect(await request("POST")).toBeTrue();
    await sendBall(wicket);
    expect(sends).toBe(0);
    const fresh = { ...wicket, seq: 12346, timestamp: new Date().toISOString() };
    await Promise.all([sendBall(fresh), sendBall(fresh)]);
    expect(sends).toBe(1);
    await request("DELETE");
    expect(await request("POST")).toBeFalse();
    await sendBall({ ...fresh, seq: 12347 });
    expect(sends).toBe(1);
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
