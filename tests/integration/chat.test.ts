import { expect, test } from "bun:test";
import { readChat, setReaction, submitChat } from "@/lib/server/chat";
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

test("replies quote the stored parent only within its match and still require moderation", async () => {
  const match = crypto.randomUUID();
  const other = crypto.randomUUID();
  await seedMatch(db, match);
  await seedMatch(db, other);
  const fan = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Ali" } });
  const options = { generate: async () => "ALLOW", publish: () => {} };
  const parent = await submitChat(db, match, fan, "Great shot", options);
  if (!parent.message) throw Error("Parent missing");
  const id = parent.message.id;
  expect(await submitChat(db, other, fan, "Yes", options, id)).toEqual({ status: 404 });
  expect(await submitChat(db, match, fan, "Yes", options, "bad")).toEqual({ status: 400 });
  expect(await submitChat(db, match, fan, "Yes", { ...options, generate: async () => "BLOCK" }, id))
    .toEqual({ status: 422 });
  const reply = await submitChat(db, match, fan, "Yes", options, id);
  if (!reply.message) throw Error("Reply missing");
  expect(reply.message.quote).toEqual({ id, name: "Ali", text: "Great shot" });
  expect(await readChat(db, match)).toContainEqual(reply.message);
});

test("reaction writes converge, publish only counts and recover private choices", async () => {
  const match = crypto.randomUUID();
  await seedMatch(db, match);
  const fan = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Ali" } });
  const second = await db.user.create({ data: { email: crypto.randomUUID() + "@example.test", name: "Sam" } });
  const parent = await submitChat(db, match, fan, "Six", { generate: async () => "ALLOW", publish: () => {} });
  if (!parent.message) throw Error("Parent missing");
  const id = parent.message.id;
  const events: LiveEvent[] = [];
  const react = (choice: unknown, user = second, target = match) =>
    setReaction(db, target, user.id, id, choice, (event) => events.push(event));
  expect(await react("clap", fan, "other")).toEqual({ status: 404 });
  expect(await react("constructor")).toEqual({ status: 400 });
  await Promise.all([react("clap"), react("clap")]);
  expect(events).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain(second.id);
  expect(await readChat(db, match)).toEqual([{ ...parent.message,
    reactions: { version: 1, clap: 1, heart: 0, fire: 0 } }]);
  await react("clap", fan);
  await react("heart");
  expect((await readChat(db, match, second.id))![0]).toMatchObject({
    mine: "heart", reactions: { version: 3, clap: 1, heart: 1, fire: 0 },
  });
  expect((await readChat(db, match, fan.id))![0].mine).toBe("clap");
  await react(null);
  await react(null);
  expect(events).toHaveLength(4);
  expect((await readChat(db, match, second.id))![0]).toMatchObject({
    mine: null, reactions: { version: 4, clap: 1, heart: 0, fire: 0 },
  });
});
