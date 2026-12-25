import { expect, test } from "bun:test";
import { readChat, submitChat } from "@/lib/server/chat";
import type { LiveEvent } from "@/lib/contracts";
import { seedMatch } from "@/lib/server/db/match";
import { testDatabase } from "./database";

const db = testDatabase();

test("only approved messages enter match history and reach the publisher after commit", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  const fan = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Maya" } });
  const events: LiveEvent[] = [];
  const send = (text: string, verdict: string) => submitChat(db, matchId, fan, text, {
    generate: async () => verdict, publish: (event) => events.push(event),
  });
  expect(await send("bad", "BLOCK")).toEqual({ status: 422 });
  expect(await send("uncertain", "unknown")).toEqual({ status: 503 });
  expect(await readChat(db, matchId)).toEqual([]);
  expect(events).toEqual([]);
  const result = await send("  Lovely   shot ", "ALLOW");
  const [message] = (await readChat(db, matchId))!;
  expect(message).toEqual({
    id: expect.any(String), timestamp: expect.any(String), text: "Lovely shot",
    author: { id: fan.id, name: "Maya" },
  });
  expect(result).toEqual({ message });
  expect(events).toEqual([{ type: "chat", matchId, message }]);
  expect(await readChat(db, "missing")).toBeNull();
});

test("a failed write never broadcasts and a lost broadcast leaves a successful write recoverable", async () => {
  const matchId = crypto.randomUUID();
  await seedMatch(db, matchId);
  const generate = async () => "ALLOW";
  const events: LiveEvent[] = [];
  const invalid = { id: "invalid-object-id", name: "Guest" };
  await expect(submitChat(db, matchId, invalid, "Four", {
    generate, publish: (event) => events.push(event),
  })).rejects.toThrow();
  expect(events).toEqual([]);
  const fan = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Ali" } });
  const sent = await submitChat(db, matchId, fan, "Six", {
    generate, publish: () => { throw Error("IPC closed"); },
  });
  const history = await readChat(db, matchId);
  expect(history).toHaveLength(1);
  expect(sent).toEqual({ message: history![0] });
});
