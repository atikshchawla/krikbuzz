import { expect, test } from "bun:test";
import { testDatabase } from "./database";

const db = testDatabase();

test("the deployed indexes enforce deduplication and support ordered match queries", async () => {
  for (const [collection, fields, unique] of [
    ["GameArchive", { matchId: 1, firstSeq: 1 }, true],
    ["Job", { sourceId: 1 }, false],
    ["Ball", { matchId: 1, seq: 1 }, true],
    ["Ball", { gameId: 1, innings: 1, seq: 1 }, false],
    ["Over", { gameId: 1, innings: 1, over: 1 }, true],
    ["Job", { kind: 1, sourceId: 1 }, true],
    ["Prediction", { gameId: 1, innings: 1, over: 1, userId: 1 }, true],
    ["Standing", { gameId: 1, userId: 1 }, true],
    ["Standing", { gameId: 1, points: -1, userId: 1 }, false],
    ["ChatMessage", { matchId: 1, timestamp: 1, _id: 1 }, false],
    ["ChatReaction", { userId: 1, messageId: 1 }, true],
    ["Commentary", { ballId: 1 }, true],
    ["Summary", { gameId: 1, innings: 1 }, true],
    ["PushSubscription", { endpoint: 1 }, true],
    ["PushDelivery", { subscriptionId: 1, matchId: 1, seq: 1 }, true],
  ] as const) {
    const { cursor } = await db.$runCommandRaw({ listIndexes: collection });
    const { firstBatch } = cursor as { firstBatch: { key: object; unique?: boolean }[] };
    const index = firstBatch.find(({ key }) => JSON.stringify(key) === JSON.stringify(fields));
    expect(index, collection).toBeDefined();
    expect(Boolean(index?.unique), collection).toBe(unique);
  }
});
