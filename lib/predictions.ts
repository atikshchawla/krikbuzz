import type { PredictionBucket, PredictionTarget, Score } from "./contracts";

export const buckets: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

// A refresh key only. The server supplies the actual target, including the next game ID.
export function predictionWindow({
  gameId, innings, over, wickets, runs, target,
}: PredictionTarget & Pick<Score, "wickets" | "runs" | "target">) {
  const transition = over === 20 || wickets === 10 || (target !== null && runs >= target);
  return [gameId, innings, transition ? "next" : over].join("/");
}

export function predictionPoints(bucket: PredictionBucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  const distance = Math.abs(buckets.indexOf(bucket) - actual);
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
