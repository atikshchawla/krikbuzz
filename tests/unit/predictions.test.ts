import { expect, test } from "bun:test";
import { predictionPoints } from "@/lib/predictions";

test("all three picks score exact, adjacent and distant totals at both boundaries", () => {
  const scores = (runs: number) => [
    predictionPoints("0-5", runs),
    predictionPoints("6-10", runs),
    predictionPoints("11+", runs),
  ];
  expect(scores(0)).toEqual([10, 3, 0]);
  expect(scores(5)).toEqual([10, 3, 0]);
  expect(scores(6)).toEqual([3, 10, 3]);
  expect(scores(10)).toEqual([3, 10, 3]);
  expect(scores(11)).toEqual([0, 3, 10]);
});
