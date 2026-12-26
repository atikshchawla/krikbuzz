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
    if (!parts.length) {
      bat.push(batRuns === 1 ? "a single" : runs);
      if (!wicket) bat.push("they pick up " + runs, "that brings " + runs + " more",
        "add " + runs + " to the total", "they take " + runs + " off that ball");
    }
    parts.push(bat);
  }
  if (wicket) {
    const kind = ["caught", "bowled", "run out", "stumped", "lbw"].includes(wicket.kind)
      ? wicket.kind : "out";
    parts.push([kind, "a wicket", "the batter is " + kind]);
  }
  if (!parts.length) parts.push(["a dot ball", "no run", "nothing added",
    "the score stays put", "nothing off that delivery", "no runs added"]);
  if (!wicket && !batRuns && parts.length === 1 && parts[0].length === 2) {
    parts[0].push("that's " + parts[0][0]);
  }
  const alternatives = parts.reduce(
    (lines, group) => lines.flatMap((line) => group.map((phrase) => line + " and " + phrase)),
  ).map((line) => {
    const end = ["four", "six", "a wide", "caught", "bowled", "a wicket"].includes(line) ? "!" : ".";
    return line[0].toUpperCase() + line.slice(1) + end;
  });
  return { key, alternatives };
}

type Facts = ReturnType<typeof describeDelivery>;

export async function writeLines(inputs: Facts[], generate: typeof generateText) {
  const reply = await generate({
    purpose: "commentary",
    system: 'For each id choose the three most natural, varied cricket lines (all if fewer). Return only a JSON array with distinct 1-based positions in that id’s alternatives. Example: [{"id":1,"picks":[2,1,3]}]',
    prompt: JSON.stringify(inputs.map(({ alternatives }, i) => ({ id: i + 1, alternatives }))),
    maxTokens: 40 * inputs.length,
  });
  const lines = new Map<string, string[]>();
  const rows = JSON.parse(reply);
  if (!Array.isArray(rows)) return lines;
  for (const [i, { key, alternatives }] of inputs.entries()) {
    const matches = rows.filter((row) => row?.id === i + 1);
    if (matches.length !== 1 || Object.keys(matches[0]).length !== 2) continue;
    const { picks, text } = matches[0];
    // Accept the previous exact-copy response during rollout.
    if (typeof text === "string" && alternatives.includes(text.trim()) && text.trim().length <= 100) {
      lines.set(key, [text.trim()]);
    } else if (Array.isArray(picks) && picks.length === Math.min(3, alternatives.length)
      && new Set(picks).size === picks.length
      && picks.every((n) => Number.isInteger(n) && n >= 1 && n <= alternatives.length)) {
      const selected = picks.map((n) => alternatives[n - 1]);
      if (selected.every((line) => line.length <= 100)) lines.set(key, selected);
    }
  }
  return lines;
}
