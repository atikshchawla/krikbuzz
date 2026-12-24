import { expect, test } from "bun:test";
import { moderateChat } from "@/lib/server/chat";

test("fans submit only the normalized text screened by the provider", async () => {
  const result = await moderateChat("  Ｗhat\u200b a\n  catch! 🏏 ", async ({ prompt }) => {
    expect(JSON.parse(prompt)).toEqual({ text: "What a catch! 🏏" });
    return "ALLOW\n";
  });
  expect(result).toEqual({ text: "What a catch! 🏏" });
});

test("only an unambiguous verdict can approve a message", async () => {
  expect(await moderateChat("Nice game", async () => "BLOCK")).toEqual({ status: 422 });
  for (const output of ["", "ALLOW BLOCK", "allow", "ALLOW because..."]) {
    expect(await moderateChat("Nice game", async () => output)).toEqual({ status: 503 });
  }
  expect(await moderateChat("Nice game", async () => { throw Error("Timeout"); }))
    .toEqual({ status: 503 });
});

test("blank, invisible, malformed and oversized text never reaches the provider", async () => {
  const allow = async () => "ALLOW";
  for (const value of [null, 3, ["hello"], " \u200e\u0000 ", "\u3164", "\ud800", "a".repeat(281), "ﬀ".repeat(150)]) {
    expect(await moderateChat(value, allow)).toEqual({ status: 400 });
  }
  const limit = "🏏".repeat(280);
  expect(await moderateChat(limit, allow)).toEqual({ text: limit });
});

test("obvious abuse is blocked locally even with an unavailable or permissive model", async () => {
  for (const message of ["you idiot!", "f.u.c.k you", "ＦＵＣＫ", "sh1t", "b\u200bitch", "kill yourself", "asshole"]) {
    expect(await moderateChat(message, async () => "ALLOW")).toEqual({ status: 422 });
    expect(await moderateChat(message, async () => { throw Error(); })).toEqual({ status: 422 });
  }
  expect(await moderateChat("Classy shot, incredible skill", async () => "ALLOW"))
    .toEqual({ text: "Classy shot, incredible skill" });
});
