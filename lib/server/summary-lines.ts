import type { Ball } from "@prisma/client";
import type { generateText } from "./ai";

type Source = Pick<Ball, "seq" | "over" | "score" | "wicket">;

export async function writeSummary(balls: Source[], generate: typeof generateText) {
  const last = balls.at(-1)!;
  const { runs, wickets, legalBalls, target } = last.score;
  const choices = new Map<string, { text: string; ballSeqs: number[] }>();
  function offer(key: string, sources: Source[], a: string, b: string) {
    const ballSeqs = sources.map(ball => ball.seq);
    choices.set(key + ":a", { text: a, ballSeqs });
    choices.set(key + ":b", { text: b, ballSeqs });
  }

  offer("score", [last], `Final score: ${runs}/${wickets}.`, `The innings closed at ${runs}/${wickets}.`);
  offer("length", [last], `The innings lasted ${legalBalls} legal ${legalBalls === 1 ? "ball" : "balls"}.`,
    `Legal balls faced: ${legalBalls}.`);
  if (target === null) {
    offer("result", [last], `The chase needs ${runs + 1} to win.`, `Target set: ${runs + 1}.`);
  } else if (runs >= target) {
    offer("result", [last], `The target of ${target} was reached.`, `The chase succeeded with ${120 - legalBalls} balls left.`);
  } else if (runs === target - 1) {
    offer("result", [last], "The match ended in a tie.", "Scores finished level.");
  } else {
    offer("result", [last], `The target of ${target} was defended.`, `The chase fell short of ${target}.`);
  }

  if (last.over > 1) {
    const overs = new Map<number, { runs: number; balls: Source[] }>();
    let previous = 0;
    for (const ball of balls) {
      const over = overs.get(ball.over) ?? { runs: 0, balls: [] };
      over.runs += ball.score.runs - previous;
      previous = ball.score.runs;
      over.balls.push(ball);
      overs.set(ball.over, over);
    }
    const [number, best] = [...overs].sort((a, b) => b[1].runs - a[1].runs)[0];
    offer("over", best.balls, `Over ${number} yielded ${best.runs} ${best.runs === 1 ? "run" : "runs"}.`,
      `Highest over total: ${best.runs} in over ${number}.`);
    const first = balls.find(ball => ball.wicket);
    if (first) offer("wicket", [first], `The first wicket fell in over ${first.over}.`,
      `Over ${first.over} brought the first wicket.`);
  }

  const raw = await generate({
    purpose: "summary", maxTokens: 72,
    system: 'Choose three cricket highlights and their wording. Return only a JSON array of three exact keys, one per topic. Include score and prefer result, over or wicket. Example: ["score:a","length:b","result:a"]. Use only available keys.',
    prompt: JSON.stringify(Object.fromEntries([...choices].map(([key, value]) => [key, value.text]))),
  });
  const keys: unknown = JSON.parse(raw);
  if (!Array.isArray(keys) || keys.length !== 3 || !keys.every(key => choices.has(key)) ||
      new Set(keys.map(key => key.split(":")[0])).size !== 3) throw new Error("Invalid summary");
  return keys.map(key => choices.get(key)!);
}
