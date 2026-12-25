import type { PrismaClient } from "@prisma/client";
import { generateRequestDetails } from "web-push";
import type { BallEvent } from "../contracts";
import { parseSubscription, vapidDetails } from "./push";

export async function dispatchWicket(
  db: PrismaClient, ball: BallEvent, config = vapidDetails(),
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const { matchId, seq, wicket, score } = ball;
  const timestamp = Date.parse(ball.timestamp);
  if (!wicket || !config || !Number.isFinite(timestamp) || Date.now() - timestamp > 30000) return;
  const payload = JSON.stringify({
    seq, timestamp, body: `${wicket.player} ${wicket.kind} · ${score.runs}/${score.wickets}`,
  });
  const devices = await db.pushSubscription.findMany({
    where: { matchId, wickets: true, subscribedAt: { lte: new Date(timestamp) } },
  });

  async function notify({ id, endpoint, p256dh, auth }: typeof devices[number]) {
    const subscription = { endpoint, keys: { p256dh, auth } };
    if (!parseSubscription(subscription)) return;
    // A unique claim before I/O also suppresses retries after ambiguous failures.
    const claim = await db.pushDelivery.create({ data: { subscriptionId: id, matchId, seq } });
    const ttl = Math.floor((timestamp + 30000 - Date.now()) / 1000);
    if (ttl < 1) return;
    const { headers, body } = generateRequestDetails(subscription, payload, {
      TTL: ttl, urgency: "high", vapidDetails: config,
    });
    const response = await send(endpoint, {
      method: "POST", headers, body: new Uint8Array(body!), redirect: "error",
      signal: AbortSignal.timeout(5000), cache: "no-store",
    });
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) {
      await db.pushSubscription.deleteMany({ where: { id, endpoint, auth, p256dh } });
    } else if (response.ok) {
      await db.pushDelivery.update({ where: { id: claim.id }, data: { sentAt: new Date() } });
    }
  }

  for (let i = 0; i < devices.length && Date.now() - timestamp < 30000; i += 8) {
    const results = await Promise.allSettled(devices.slice(i, i + 8).map(notify));
    if (results.some((r) => r.status === "rejected" && r.reason?.code !== "P2002")) {
      console.warn("Wicket notification failed");
    }
  }
}

export function notifyWicket(db: PrismaClient, ball: BallEvent) {
  if (ball.wicket) return dispatchWicket(db, ball).catch(() => console.warn("Wicket dispatch unavailable"));
}
