import { Redis } from "ioredis";
import type { LiveEvent } from "../lib/contracts";

export type Batch = { type: "batch"; serial: number; events: LiveEvent[] };
export type Receipt = { type: "receipt"; serial: number };

const rejectionBackoffMs = 60_000;

function connect() {
  if (!process.env.REDIS_URL) return;
  const client = new Redis(process.env.REDIS_URL, {
    enableReadyCheck: false, disableClientInfo: true, enableOfflineQueue: false,
    autoResubscribe: false, autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0, commandTimeout: 1000, connectTimeout: 2000,
    retryStrategy: attempt => Math.min(250 * 2 ** attempt, 30_000),
  });
  // Never expose connection details or block feed startup on Redis.
  client.on("error", () => {});
  return client;
}

export function subscribe(channel: string, receive: (batch: Batch) => void) {
  const client = connect();
  let retry: NodeJS.Timeout | undefined;
  client?.on("ready", () => {
    clearTimeout(retry);
    void client.subscribe(channel).catch(() => {
      if (client.status === "ready") {
        retry = setTimeout(() => client.disconnect(true), rejectionBackoffMs).unref();
      }
    });
  });
  client?.on("message", (name, data) => {
    if (name !== channel) return;
    let batch: Batch;
    try { batch = JSON.parse(data); } catch { return; }
    if (batch?.type === "batch" && Number.isSafeInteger(batch.serial) &&
      Array.isArray(batch.events) && batch.events.every((event) =>
        typeof event?.matchId === "string" &&
        ["ball", "commentary", "chat", "leaderboard", "summary"].includes(event.type))) {
      receive(batch);
    }
  });
  return () => {
    clearTimeout(retry);
    client?.disconnect();
  };
}

export function createFanout(client = connect(), clock = () => performance.now()) {
  const channel = "krikbuzz:live:" + crypto.randomUUID();
  const subscribers = new Set<(batch: Batch) => void>();
  const pending = new Map<number, Set<(batch: Batch) => void>>();
  // One gateway-wide budget. Allow bursts, then refill one PUBLISH per
  // 30s. Excess batches keep their serial and go straight to both hubs.
  const capacity = 256;
  const refillMs = 30_000;
  let credits = capacity;
  let lastRefill = clock();
  let retryAt = 0;
  let serial = 0;
  let fallbacks = 0;
  const since = new Date().toISOString();
  let publishAttempts = 0;
  let pressureBatches = 0;
  let events: LiveEvent[] = [];

  function flush() {
    if (!subscribers.size) {
      events = [];
      return;
    }
    const batch: Batch = { type: "batch", serial: ++serial, events };
    events = [];
    const now = clock();
    const earned = Math.floor((now - lastRefill) / refillMs);
    lastRefill += earned * refillMs;
    credits = Math.min(capacity, credits + earned);
    if (!credits) {
      pressureBatches++;
      for (const send of subscribers) send(batch);
      return;
    }
    const missing = new Set(subscribers);
    function fallback() {
      pending.delete(batch.serial);
      for (const send of missing) if (subscribers.has(send)) {
        fallbacks++;
        send(batch);
      }
      missing.clear();
    }
    if (client?.status !== "ready" || Date.now() < retryAt) return fallback();
    credits--;
    pending.set(serial, missing);
    setTimeout(fallback, 150).unref();
    publishAttempts++;
    void client.publish(channel, JSON.stringify(batch)).catch((error) => {
      // A server rejection (quota or ACL) can persist on a healthy TCP socket.
      if (error.name === "ReplyError") retryAt = Date.now() + rejectionBackoffMs;
      fallback();
    });
  }

  return {
    channel,
    fallbacks: () => fallbacks,
    snapshot() {
      const status = !client ? "disabled" : client.status !== "ready" ? "disconnected"
        : Date.now() < retryAt ? "backoff" : "ready";
      return { since, status, publishAttempts, pressureBatches, fallbackCopies: fallbacks };
    },
    get serial() { return serial; },
    attach(send: (batch: Batch) => void) {
      subscribers.add(send);
      return {
        detach: () => subscribers.delete(send),
        acknowledge: (id: number) => pending.get(id)?.delete(send),
      };
    },
    publish(event: LiveEvent) {
      if (!events.length) queueMicrotask(flush);
      events.push(event);
    },
    stop() {
      subscribers.clear();
      client?.disconnect();
    },
  };
}
