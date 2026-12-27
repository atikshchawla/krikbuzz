import { expect, test } from "bun:test";
import { mergeChat } from "@/lib/chat-history";

test("late history, a POST reply and a live echo converge without losing newer messages", () => {
  const fan = { id: "fan", name: "Sam" };
  const first = { id: "a", author: fan, text: "Great", timestamp: "2026-12-24T00:00:00.000Z" };
  const second = { ...first, id: "b" };
  const third = { ...first, id: "0", timestamp: "2026-12-24T00:00:01.000Z" };
  const live = mergeChat([third], [second]);
  expect(mergeChat(live, [first, second])).toEqual([first, second, third]);
  const burst = Array.from({ length: 60 }, (_, i) => ({ ...first, id: String(100 + i) }));
  expect(mergeChat([], burst)).toEqual(burst.slice(10));
});

test("late private confirmations and public echoes advance independently", () => {
  const message = { id: "a", author: { id: "f", name: "Ali" }, text: "Six", timestamp: "now" };
  const one = { ...message, reactions: { version: 1, heart: 1, clap: 0, fire: 0 }, mine: "heart" as const };
  const two = { ...message, reactions: { version: 2, heart: 1, clap: 1, fire: 0 } };
  const live = mergeChat([two], [one, message, two]);
  expect(live[0]).toMatchObject({ mine: "heart", reactions: two.reactions });
  const cleared = { ...message, reactions: { ...two.reactions, version: 3, heart: 0 }, mine: null };
  expect(mergeChat(live, [cleared, one, two])[0]).toMatchObject(cleared);
});
