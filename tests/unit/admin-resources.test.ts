import { afterEach, expect, mock, spyOn, test } from "bun:test";
import type { PrismaClient } from "@prisma/client";
import * as db from "@/lib/server/db/client";
import * as config from "@/lib/server/config";
import { GET } from "@/app/api/admin/resources/route";

afterEach(() => mock.restore());

function fixture(role: "fan" | "admin") {
  const findMany = mock(async () => [
    { id: new Date().toISOString().slice(0, 10) + "/ask", requests: 3, reserved: 8, private: "hidden" },
  ]);
  spyOn(config, "readConfig").mockReturnValue({ PORT: 3000, SESSION_SECRET: "fixture".repeat(6) });
  spyOn(db, "getDb").mockReturnValue({
    session: { findUnique: async () => ({ user: { role, email: "hidden" }, expiresAt: new Date(Date.now() + 60000) }) },
    aiUsage: { findMany },
  } as unknown as PrismaClient);
  return findMany;
}

function request(signedIn = true) {
  return GET(new Request("http://localhost/api/admin/resources", {
    headers: signedIn ? { authorization: "Bearer " + "a".repeat(43) } : {},
  }));
}

test("guest and fan denials are uncached and never read usage", async () => {
  const usage = fixture("fan");
  for (const [response, status] of [[await request(false), 401], [await request(), 403]] as const) {
    expect(response.status).toBe(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(Object.keys(await response.json())).toEqual(["error"]);
  }
  expect(usage).not.toHaveBeenCalled();
});

test("admin sees only today's shared reservations and internal caps", async () => {
  const usage = fixture("admin");
  const response = await request();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  const day = new Date().toISOString().slice(0, 10);
  expect(usage).toHaveBeenCalledWith({
    where: { id: { in: ["commentary", "chat", "ask", "summary"].map(p => day + "/" + p) } },
    select: { id: true, requests: true, reserved: true },
  });
  expect(body.ai).toEqual({
    utcDay: day, scope: "database", status: "available", unit: "estimated-neurons",
    purposes: {
      ask: { requests: 3, reserved: 8, cap: 2500 },
      chat: { requests: 0, reserved: 0, cap: 2500 },
      commentary: { requests: 0, reserved: 0, cap: 1200 },
      summary: { requests: 0, reserved: 0, cap: 1800 },
    },
  });
  expect(body.providerBilling).toBeNull();
  expect(JSON.stringify(body)).not.toContain("hidden");
});

test("usage failure preserves caps without fabricating zeros or leaking diagnostics", async () => {
  fixture("admin").mockRejectedValueOnce(new Error("hidden"));
  const response = await request();
  const body = await response.json();
  expect(body.ai.status).toBe("unavailable");
  expect(body.ai.purposes.ask).toEqual({ cap: 2500, requests: null, reserved: null });
  expect(JSON.stringify(body)).not.toContain("hidden");
});

test("admin counts chat EVAL attempts including limits and failures, without polling", async () => {
  fixture("admin");
  const { Redis } = await import("ioredis");
  const { createChatLimiter } = await import("@/lib/server/chat-limit");
  spyOn(Redis.prototype, "connect").mockResolvedValue(undefined);
  const command = spyOn(Redis.prototype, "eval").mockResolvedValueOnce(0)
    .mockResolvedValueOnce(42).mockRejectedValueOnce(new Error("hidden"));
  const limiter = createChatLimiter("redis://127.0.0.1:1");
  const before = (await (await request()).json()).redis.chat;
  expect(before.evalAttempts).toBe(0);
  await limiter.attempt("hidden");
  expect(await limiter.attempt("hidden")).toBe(42);
  await expect(limiter.attempt("hidden")).rejects.toThrow();
  const body = await (await request()).json();
  expect(body.redis.chat).toMatchObject({ scope: "next-process", evalAttempts: 3, lastResult: "error" });
  expect(body.redis.fanout).toEqual({ scope: "gateway-process", status: "unavailable" });
  expect(command).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(body)).not.toContain("hidden");
  limiter.close();
});

test("private IPC correlates replies, drops extra fields and removes listeners", async () => {
  const { EventEmitter } = await import("node:events");
  const { readFanout } = await import("@/lib/server/resource-ipc");
  const snapshot = {
    since: "2026-12-01T00:00:00.000Z", status: "ready",
    publishAttempts: 12, pressureBatches: 2, fallbackCopies: 4,
  };
  const ipc = Object.assign(new EventEmitter(), {
    connected: true,
    send(message: { channel: string; id: string }) {
      ipc.emit("message", { ...message, id: "wrong", snapshot: {} });
      ipc.emit("message", { ...message, snapshot: { ...snapshot, private: "hidden" } });
      return true;
    },
  });
  expect(await readFanout(ipc)).toEqual({ scope: "gateway-process", ...snapshot });
  expect(ipc.listenerCount("message")).toBe(0);
  ipc.send = () => { throw new Error("hidden"); };
  expect(await readFanout(ipc)).toEqual({ scope: "gateway-process", status: "unavailable" });
  expect(ipc.listenerCount("message")).toBe(0);
  ipc.send = () => true;
  expect(await readFanout(ipc)).toEqual({ scope: "gateway-process", status: "unavailable" });
  expect(ipc.listenerCount("message")).toBe(0);
});

test("admin snapshot exposes only operational scalars and caps unfinished jobs", async () => {
  fixture("admin");
  const database = db.getDb();
  const timestamp = new Date("2026-01-01T12:00:00Z");
  Object.assign(database, {
    match: { findUnique: async () => ({ seq: 42, leaseUntil: new Date(Date.now() + 60000), leaseOwner: "hidden" }) },
    ball: { findUnique: async () => ({ timestamp, striker: "hidden" }) },
    job: { aggregateRaw: async () => [{ count: 101 }] },
    $runCommandRaw: async () => ({ dataSize: 120, indexSize: 50, db: "hidden" }),
  });
  const body = await (await request()).json();
  expect(body.match).toEqual({ seq: 42, leaseActive: true, lastBall: timestamp.toISOString() });
  expect(body.pendingCommentary).toEqual({ count: 100, more: true });
  expect(body.storage).toEqual({ dataBytes: 120, indexBytes: 50 });
  expect(JSON.stringify(body)).not.toContain("hidden");
});

test("failed delivery and storage reads preserve sequence and a verified empty queue", async () => {
  fixture("admin");
  Object.assign(db.getDb(), {
    match: { findUnique: async () => ({ seq: 9, leaseUntil: new Date(0) }) },
    ball: { findUnique: async () => { throw new Error("hidden"); } },
    job: { aggregateRaw: async () => [] },
    $runCommandRaw: async () => { throw new Error("hidden"); },
  });
  const body = await (await request()).json();
  expect(body.match).toEqual({ seq: 9, leaseActive: false, lastBall: null });
  expect(body.pendingCommentary).toEqual({ count: 0, more: false });
  expect(body.storage).toBeNull();
  expect(JSON.stringify(body)).not.toContain("hidden");
});
