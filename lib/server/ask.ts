import type { AskResponse, Innings } from "@/lib/contracts";
import { scoreMetrics } from "@/lib/t20";
import type { Feed } from "@/lib/live-feed";

export type Generate = (request: {
  purpose: "ask"; system: string; prompt: string; maxTokens: number;
}) => Promise<string>;

const refusal = "I can only answer questions about recorded play in this game.";

// Restrict scope before asking the classifier. Names, other matches, future
// claims and instructions are outside this vocabulary even if it guesses a stat.
const vocabulary = new Set((
  "who who's is was are has the in this game match for so far right now please " +
  "top highest leading scorer scorers run runs scored most made got with " +
  "what what's score innings first 1st 1 second 2nd 2 how many extras current " +
  "rate wickets have fallen target which batter out front bat chase down live " +
  "tell me can you give us at moment to win needed need do they from balls left"
).split(" "));

const stats = {
  topScorer: /\b(scorers?|most runs|leading run|in front with the bat)\b/,
  score: /\bscore\b/,
  runRate: /\brun rate\b/,
  wickets: /\bwickets\b/,
  extras: /\bextras\b/,
  target: /\b(target|chase|to win|needed)\b/,
};
type Stat = keyof typeof stats;
const system = 'Classify a cricket question. Return only JSON like {"stat":"topScorer","innings":null}. ' +
  'Use innings 1 or 2 only if specified, otherwise null. Use stat "refuse" for anything unsupported. ' +
  'Allowed stats: ' + Object.keys(stats).join(", ") + '. Never answer the question.';

// Only complete, unambiguous phrases can bypass a missing provider.
function fallback(text: string): Stat | undefined {
  const phrase = text
    .replace(/ (?:in |for )?(?:the |this )?(?:(?:first|second|1st|2nd) innings|innings [12]|game|match|innings)$/, "")
    .replace(/^(?:(?:what|who)(?:'s| is| was) |how many )?(?:the )?(?:current |live )?/, "");
  if (/^(?:top scorer|highest run scorer|who (?:has |scored |has scored |made )the most runs)$/.test(phrase)) return "topScorer";
  if (phrase === "score") return "score";
  if (phrase === "run rate") return "runRate";
  if (/^wickets(?: have fallen| down)?$/.test(phrase)) return "wickets";
  if (phrase === "extras") return "extras";
  if (/^(?:target|runs (?:are )?needed(?: to win)?)$/.test(phrase)) return "target";
}

export async function askMatch(feed: Feed, question: string, generate: Generate): Promise<AskResponse> {
  const text = question.toLowerCase().trim().replace(/[?.!]$/, "").replace(/\s+/g, " ");
  if (!text.split(" ").every((word) => vocabulary.has(word))) return { answer: refusal };
  const first = /\b(?:(?:first|1st) innings|innings 1)\b/.test(text);
  const second = /\b(?:(?:second|2nd) innings|innings 2)\b/.test(text);
  const unscoped = text.replace(/\b(?:(?:first|second|1st|2nd) innings|innings [12])\b/, "");
  if (/\b(first|second|1st|2nd|1|2|highest score)\b/.test(unscoped)) return { answer: refusal };
  const explicit = first ? 1 : second ? 2 : null;
  const innings = explicit ?? (/\binnings\b/.test(text) ? feed.innings : null);
  const candidates = (Object.keys(stats) as Stat[]).filter((key) => stats[key].test(text));
  if (candidates.length !== 1) return { answer: refusal };
  let output: string;
  try {
    output = await generate({ purpose: "ask", prompt: question, system, maxTokens: 64 });
  } catch {
    const stat = fallback(text);
    return stat ? { answer: describe(feed, stat, innings), sourceSeq: feed.seq, aiUnavailable: true }
      : { answer: refusal, aiUnavailable: true };
  }
  try {
    const choice = JSON.parse(output);
    const stat = candidates.find((key) => key === choice?.stat);
    if (!stat || choice.innings !== explicit ||
        Object.keys(choice).length !== 2) return { answer: refusal };
    return { answer: describe(feed, stat, innings), sourceSeq: feed.seq };
  } catch {
    return { answer: refusal };
  }
}

function count(value: number, unit: string) {
  return `${value} ${unit}${value === 1 ? "" : "s"}`;
}

function describe(feed: Feed, stat: Stat, innings: Innings | null) {
  const number = innings ?? feed.innings;
  const card = feed.scorecard[number];
  if (!card) {
    const scope = innings ? ` for innings ${innings}` : "";
    return `No deliveries recorded${scope} yet.`;
  }

  const { score, extras } = card;
  const { runs: total, wickets, target } = score;
  const prefix = `Innings ${number}: `;
  switch (stat) {
    case "score": return prefix + `${total}/${wickets} after ${scoreMetrics(score).overs} overs.`;
    case "runRate": return prefix + `${scoreMetrics(score).runRate.toFixed(2)} runs per over.`;
    case "wickets": return prefix + count(wickets, "wicket") + " down.";
    case "extras": {
      const { wides, noBalls, byes, legByes } = extras;
      const details = [count(wides, "wide"), count(noBalls, "no-ball"), count(byes, "bye"), count(legByes, "leg bye")];
      return prefix + count(wides + noBalls + byes + legByes, "extra") + ` (${details.join(", ")}).`;
    }
    case "target": {
      if (target === null) return "No chase target recorded yet.";
      const done = total >= target || wickets === 10 || score.legalBalls === 120;
      return `The target is ${count(target, "run")}. ` + (done ? "The chase is complete."
        : `${count(target - total, "run")} needed from ${count(120 - score.legalBalls, "ball")}.`);
    }
  }
  const batters = innings ? card.batters : Object.values(feed.scorecard).flatMap((line) => line.batters);
  const runs = Math.max(...batters.map((b) => b.runs));
  const names = batters.filter((b) => b.runs === runs).map((b) => b.name);
  const leaders = new Intl.ListFormat("en").format(names);
  return names.length > 1 ? `${leaders} are tied on ${count(runs, "run")} each.`
    : `${leaders} leads with ${count(runs, "run")}.`;
}
