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
