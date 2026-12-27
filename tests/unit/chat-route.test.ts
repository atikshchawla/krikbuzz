import { expect, test } from "bun:test";
import { POST, PUT } from "@/app/api/matches/[id]/chat/route";

test("reply and reaction writes reject guests and foreign cookie origins before reading JSON", async () => {
  const context = { params: Promise.resolve({ id: "match" }) };
  for (const [method, handler] of [["POST", POST], ["PUT", PUT]] as const) {
    const url = "https://example.test/api/matches/match/chat";
    expect((await handler(new Request(url, { method }), context)).status).toBe(401);
    const headers = { cookie: "__Host-krikbuzz=test", origin: "https://other.test" };
    expect((await handler(new Request(url, { method, headers }), context)).status).toBe(403);
  }
});
