import { expect, test } from "bun:test";
import { predictionPoints, predictionWindow } from "@/lib/predictions";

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

test("panel keeps the same pick through an over, and resets on a first attempt, early finish or game loop", () => {
  const first = { gameId: "one", innings: 1 as const, runs: 0, wickets: 0, target: null, over: 1 };
  const open = predictionWindow(first);
  expect(predictionWindow({ ...first, runs: 4 })).toBe(open);
  expect(predictionWindow({ ...first, over: 2 })).not.toBe(open);
  expect(predictionWindow({ ...first, wickets: 10 })).toBe(predictionWindow({ ...first, over: 20 }));
  const chase = { ...first, innings: 2 as const, target: 20 };
  expect(predictionWindow(chase)).not.toBe(open);
  expect(predictionWindow({ ...chase, runs: 20 })).toBe(predictionWindow({ ...chase, over: 20 }));
  expect(predictionWindow({ ...first, gameId: "two" })).not.toBe(open);
});
