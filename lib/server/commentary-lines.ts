import type { Ball } from "@prisma/client";
import { model, type generateText } from "./ai";

type Outcome = Pick<Ball, "batRuns" | "extras" | "wicket">;

export function describeDelivery({ batRuns, extras, wicket }: Outcome) {
  const key = JSON.stringify([model, batRuns, extras.wides, extras.noBalls,
    extras.byes, extras.legByes, wicket?.kind ?? null]);
  // Only the outcome is described. No player, game or score is part of
  // the prompt or may appear in a reusable line.
  const parts: string[][] = [];
  const { wides, noBalls, byes, legByes } = extras;
  if (wides) parts.push(wides === 1 ? ["a wide", "one wide"] : [wides + " wides"]);
  if (noBalls) parts.push(noBalls === 1 ? ["a no-ball", "one no-ball"] : [noBalls + " no-balls"]);
  if (byes) parts.push(byes === 1 ? ["a bye", "one bye"] : [byes + " byes"]);
  if (legByes) parts.push(legByes === 1 ? ["a leg bye", "one leg bye"] : [legByes + " leg byes"]);
  if (batRuns) {
    const runs = ["", "one", "two", "three", "four", "five", "six"][batRuns] ?? String(batRuns);
    const bat = [runs + (batRuns === 1 ? " run" : " runs") + " off the bat"];
    if (batRuns === 1) bat.push("a single off the bat");
    if (!parts.length) bat.push(batRuns === 1 ? "a single" : runs);
    parts.push(bat);
  }
  if (wicket) {
    const kind = ["caught", "bowled", "run out", "stumped", "lbw"].includes(wicket.kind)
      ? wicket.kind : "out";
    parts.push([kind, "a wicket", "the batter is " + kind]);
  }
  if (!parts.length) parts.push(["a dot ball", "no run", "nothing added"]);
  return { key, parts };
}

type Facts = ReturnType<typeof describeDelivery>;

export async function writeLines(inputs: Facts[], generate: typeof generateText) {
  const reply = await generate({
    purpose: "commentary",
    system: 'Write a short English cricket line per id. Return only a JSON array of {"id":1,"text":"..."} objects. Use one phrase from EACH group in order. Join groups with " and " or ", then ". Optionally start with "That’s " or "It’s ". Capitalize the first letter. End with . or !',
    prompt: JSON.stringify(inputs.map(({ parts }, i) => ({ id: i + 1, groups: parts }))),
    maxTokens: 40 * inputs.length,
  });
  const lines = new Map<string, string>();
  const rows = JSON.parse(reply);
  if (!Array.isArray(rows)) return lines;
  for (const [i, { key, parts }] of inputs.entries()) {
    const matches = rows.filter((row) => row?.id === i + 1);
    const text = matches[0]?.text;
    const grammar = parts.map((part) => "(?:" + part.join("|") + ")").join("(?: and |, then )");
    if (matches.length === 1 && typeof text === "string" && text.length <= 100 &&
        /^[A-Z]/.test(text) && new RegExp("^(?:(?:that|it)['’]s )?" + grammar + "[.!]$", "i").test(text)) {
      lines.set(key, text);
    }
  }
  return lines;
}
