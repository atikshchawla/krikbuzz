// Only these complete panel prompts can skip classification.
export const suggestions = {
  topScorer: "Who is the top scorer?",
  extras: "How many extras?",
  runRate: "What is the run rate?",
  partnership: "Latest partnership?",
  boundaries: "How many fours and sixes?",
  bowlingFigures: "Bowling figures?",
  compareInnings: "Compare innings",
} as const;

export function followUps(context: string | null, recorded: number[]) {
  if (!context) return [];
  const scope = context.split(".")[1];
  return recorded.filter(number => String(number) !== scope)
    .map(number => number === 1 ? "And in the first innings?" : "And in the second innings?");
}
