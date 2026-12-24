import type { PredictionBucket } from "./contracts";

export const buckets: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

export function predictionPoints(bucket: PredictionBucket, runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  const distance = Math.abs(buckets.indexOf(bucket) - actual);
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}
