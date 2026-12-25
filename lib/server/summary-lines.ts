import type { Ball } from "@prisma/client";
import type { generateText } from "./ai";

type Source = Pick<Ball, "seq" | "over" | "score" | "wicket">;

export async function writeSummary(balls: Source[], generate: typeof generateText) {
  const last = balls.at(-1)!;
  const { runs, wickets, legalBalls, target } = last.score;
  const choices: { fact: string; text: string; ballSeqs: number[] }[] = [];
  function offer(fact: string, text: string, sources: Source[] = [last]) {
    choices.push({ fact, text, ballSeqs: sources.map(ball => ball.seq) });
  }

  offer(`Score ${runs}/${wickets}`, `Final score: ${runs}/${wickets}.`);
  offer(`Legal balls ${legalBalls}`, `Legal balls faced: ${legalBalls}.`);
  if (target === null) {
    offer(`Target ${runs + 1}`, `Target set: ${runs + 1}.`);
  } else if (runs >= target) {
    offer(`Chased ${target}`, `The target of ${target} was reached.`);
  } else if (runs === target - 1) {
    offer("Tie", "The match ended in a tie.");
  } else {
    offer(`Defended ${target}`, `The target of ${target} was defended.`);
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
    offer(`Best over ${number}: ${best.runs} runs`, `Highest over total: ${best.runs} in over ${number}.`, best.balls);
    const first = balls.find(ball => ball.wicket);
    if (first) offer(`First wicket: over ${first.over}`, `The first wicket fell in over ${first.over}.`, [first]);
  }

  const raw = await generate({
    purpose: "summary", maxTokens: 72,
    system: "You select cricket highlights. Output IDs only.",
    prompt: [
      "Pick the three most important facts. Include the score. Use each ID once.",
      ...choices.map(({ fact }, i) => `${i + 1}. ${fact}`),
      "Reply with only three IDs separated by commas. No words or formatting.",
    ].join("\n"),
  });

  // Accept plain IDs or a numeric array, never extract numbers from prose.
  const reply = raw.trim();
  const list = reply.startsWith("[") && reply.endsWith("]") ? reply.slice(1, -1).trim() : reply;
  if (!/^[1-9](?:(?:\s*,\s*|\s+)[1-9]){2}$/.test(list)) throw new Error("Invalid summary");
  const ids = list.split(/[,\s]+/).map(Number);
  if (new Set(ids).size !== 3 || ids.some(id => id > choices.length)) throw new Error("Invalid summary");
  return ids.map(id => {
    const { text, ballSeqs } = choices[id - 1];
    return { text, ballSeqs };
  });
}
