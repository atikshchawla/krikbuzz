import type { AskResponse, Innings } from "@/lib/contracts";
import { suggestions } from "@/lib/ask-suggestions";
import { scoreMetrics } from "@/lib/t20";
import type { Feed } from "@/lib/live-feed";

export type Generate = typeof import("./ai").generateText;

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
const extended = {
  fours: /^fours(?: (?:have been|were) hit)?$/,
  sixes: /^sixes(?: (?:have been|were) hit)?$/,
  boundaries: /^(?:fours and sixes|boundaries)(?: (?:have been|were) hit)?$/,
  mostFours: /^who (?:has )?(?:hit |scored )?(?:the )?most fours$/,
  mostSixes: /^who (?:has )?(?:hit |scored )?(?:the )?most sixes$/,
  bestBowling: /^(?:who (?:has|had) (?:the )?)?best bowling figures$/,
  bowlingFigures: /^bowling figures$/,
  partnership: /^(?:current |latest )?(?:partnership|stand)$/,
};
type Stat = keyof typeof stats | keyof typeof extended | "compareInnings";

const suggestedStats = new Map<string, Stat>(
  (Object.keys(suggestions) as (keyof typeof suggestions)[]).map(stat => [suggestions[stat], stat]),
);

// Match the entire request before letting a classifier select a new statistic.
function extendedStat(text: string): Stat | undefined {
  if (/^(?:compare (?:the |both )?innings(?: scores)?|which innings (?:has|had) more runs|compare the first and second innings)$/.test(text)) {
    return "compareInnings";
  }
  if (/^how many /.test(text) && !/^how many (?:fours|sixes|boundaries)\b/.test(text)) return;
  const phrase = text
    .replace(/ (?:in |for )?(?:the |this )?(?:(?:first|second|1st|2nd) innings|innings [12]|innings)$/, "")
    .replace(/^(?:(?:what|how much)(?:'s| is| was| are| were) |how many |show (?:me )?)?(?:the )?/, "")
    .replace(/^(?:(?:first|second|1st|2nd) innings|innings [12]) /, "");
  return (Object.keys(extended) as (keyof typeof extended)[]).find(key => extended[key].test(phrase));
}
const system = 'Classify a cricket question. Return only JSON like {"stat":"topScorer","innings":null}. ' +
  'Use innings 1 or 2 only if specified, otherwise null. Use stat "refuse" for anything unsupported. ' +
  'Allowed stats: ' + [...Object.keys(stats), ...Object.keys(extended), "compareInnings"].join(", ") + '. For comparisons use null innings. Use boundaries for fours and sixes together. Never answer the question.';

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

export type FollowStat = Exclude<Stat, "compareInnings" | "target">;
type Context = {
  previous?: FollowStat;
  remember?: (stat: FollowStat, scope: Innings | null) => void;
};

export async function askMatch(feed: Feed, question: string, generate: Generate, context: Context = {}): Promise<AskResponse> {
  function grounded(stat: Stat, innings: Innings | null) {
    if (stat !== "compareInnings" && stat !== "target") {
      const acrossGame = stat === "topScorer" || stat === "mostFours" || stat === "mostSixes";
      context.remember?.(stat, innings ?? (acrossGame ? null : feed.innings));
    }
    return { answer: describe(feed, stat, innings), sourceSeq: feed.seq };
  }
  const suggested = suggestedStats.get(question.trim());
  if (suggested) return grounded(suggested, null);

  const text = question.toLowerCase().trim().replace(/[?.!]$/, "").replace(/\s+/g, " ");
  const follow = /^(?:and |what about |how about )?(?:in |for )?(?:the )?((?:first|second|1st|2nd|current|this) innings|innings [12])$/.exec(text);
  if (follow) {
    if (!context.previous) return { answer: refusal };
    const scope = follow[1];
    const number = /first|1/.test(scope) ? 1 : /second|2/.test(scope) ? 2 : feed.innings;
    return grounded(context.previous, number);
  }
  const exact = extendedStat(text);
  if (!exact && !text.split(" ").every((word) => vocabulary.has(word))) return { answer: refusal };
  const scope = exact === "compareInnings" ? "" : text;
  const first = /\b(?:(?:first|1st) innings|innings 1)\b/.test(scope);
  const second = /\b(?:(?:second|2nd) innings|innings 2)\b/.test(scope);
  const unscoped = scope.replace(/\b(?:(?:first|second|1st|2nd) innings|innings [12])\b/, "");
  if (/\b(first|second|1st|2nd|1|2|highest score)\b/.test(unscoped)) return { answer: refusal };
  const explicit = first ? 1 : second ? 2 : null;
  const innings = explicit ?? (/\binnings\b/.test(scope) ? feed.innings : null);
  const candidates: Stat[] = exact ? [exact] : (Object.keys(stats) as (keyof typeof stats)[]).filter((key) => stats[key].test(text));
  if (candidates.length !== 1) return { answer: refusal };
  let output: string;
  try {
    output = await generate({ purpose: "ask", prompt: question, system, maxTokens: 64 });
  } catch {
    const stat = exact ?? fallback(text);
    return stat ? { ...grounded(stat, innings), aiUnavailable: true }
      : { answer: refusal, aiUnavailable: true };
  }
  try {
    const choice = JSON.parse(output);
    const stat = candidates.find((key) => key === choice?.stat);
    if (!stat || choice.innings !== explicit ||
        Object.keys(choice).length !== 2) return { answer: refusal };
    return grounded(stat, innings);
  } catch {
    return { answer: refusal };
  }
}

function count(value: number, unit: string) {
  return `${value} ${unit}${value === 1 ? "" : unit === "six" ? "es" : "s"}`;
}

function describe(feed: Feed, stat: Stat, innings: Innings | null): string {
  if (stat === "compareInnings") {
    const { 1: first, 2: second } = feed.scorecard;
    if (!first || !second) return "Both innings need recorded deliveries for a comparison.";
    const difference = first.score.runs - second.score.runs;
    const gap = difference === 0 ? "Scores are level."
      : `Innings ${difference > 0 ? 1 : 2} has ${Math.abs(difference)} more run${Math.abs(difference) === 1 ? "" : "s"}.`;
    return [describe(feed, "score", 1), describe(feed, "score", 2), gap].join(" ");
  }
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
    case "fours":
    case "sixes":
    case "boundaries": {
      if (!card.batters.length) return prefix + "No batting figures recorded yet.";
      const totalHits = (key: "fours" | "sixes") => card.batters.reduce((sum, row) => sum + row[key], 0);
      const fours = count(totalHits("fours"), "four");
      const sixes = count(totalHits("sixes"), "six");
      return prefix + (stat === "boundaries" ? fours + " and " + sixes : stat === "fours" ? fours : sixes) + ".";
    }
    case "bestBowling":
    case "bowlingFigures": {
      if (!card.bowlers.length) return prefix + "No bowling figures recorded yet.";
      let rows = card.bowlers;
      if (stat === "bestBowling") {
        const most = Math.max(...rows.map(row => row.wickets));
        rows = rows.filter(row => row.wickets === most);
        const fewest = Math.min(...rows.map(row => row.runs));
        rows = rows.filter(row => row.runs === fewest);
      }
      return prefix + rows.map(row => {
        const overs = scoreMetrics({ ...score, legalBalls: row.legalBalls }).overs;
        return `${row.name}: ${row.wickets}/${row.runs} in ${overs} overs.`;
      }).join(" ");
    }
    case "partnership": {
      const stand = card.partnership;
      if (!stand) return prefix + "No partnership recorded yet.";
      const [a, b] = stand.pair;
      return prefix + `Latest partnership: ${a.name} and ${b.name} added ${count(stand.runs, "run")} ` +
        `from ${count(stand.legalBalls, "legal ball")}, including ${count(stand.extras, "extra")}.` +
        (stand.endedByWicket ? " A wicket ended this stand." : "");
    }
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
  if (!batters.length) return "No batting figures recorded yet.";
  const key = stat === "mostFours" ? "fours" : stat === "mostSixes" ? "sixes" : "runs";
  const highest = Math.max(...batters.map((b) => b[key]));
  if (!highest && key !== "runs") return `No ${key} recorded yet.`;
  const amount = count(highest, key === "runs" ? "run" : key === "fours" ? "four" : "six");
  const names = batters.filter((b) => b[key] === highest).map((b) => b.name);
  const leaders = new Intl.ListFormat("en").format(names);
  return names.length > 1 ? `${leaders} are tied on ${amount} each.`
    : `${leaders} leads with ${amount}.`;
}
