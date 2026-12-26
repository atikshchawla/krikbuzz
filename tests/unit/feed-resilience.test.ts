import { expect, test } from "bun:test";
import { createFeed, type FeedMessage } from "../../runtime/feed";

test("a late watch failure cannot disconnect a replacement room on the same hub", async () => {
  const first = Promise.withResolvers<{ seq: number }>();
  let calls = 0;
  const match = { findUniqueOrThrow: () => ++calls === 1 ? first.promise : { seq: 9 } };
  const server = globalThis as typeof globalThis & { krikbuzzDb?: unknown };
  const previous = server.krikbuzzDb;
  server.krikbuzzDb = { match };
  const feed = createFeed();
  const messages: FeedMessage[] = [];
  const send = (message: FeedMessage) => { messages.push(message); };
  const matchId = "demo";
  try {
    const pending = feed.receive(send, { type: "watch", matchId });
    await feed.receive(send, { type: "leave", matchId });
    await feed.receive(send, { type: "watch", matchId });
    first.reject(new Error("read interrupted"));
    await pending;
    expect(messages).toEqual([{ type: "head", matchId, seq: 9 }]);
    feed.disconnect(send);
    expect(feed.watched(matchId)).toBe(false);
  } finally {
    feed.stop();
    server.krikbuzzDb = previous;
  }
});
