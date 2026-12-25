import { expect, test } from "bun:test";
import { writeSummary } from "@/lib/server/summary-lines";

const chase = [{
  seq: 45, over: 1, wicket: null,
  score: { runs: 1, wickets: 0, legalBalls: 0, target: 1 },
}];

test("a chase won on a wide has three distinct facts with the same source", async () => {
  expect(await writeSummary(chase, async () => '["score:a","length:b","result:a"]')).toEqual([
    { text: "Final score: 1/0.", ballSeqs: [45] },
    { text: "Legal balls faced: 0.", ballSeqs: [45] },
    { text: "The target of 1 was reached.", ballSeqs: [45] },
  ]);
});

test("invented prose, unavailable facts, wrong counts and duplicate topics are rejected", async () => {
  for (const invalid of [
    ["score:a", "length:b", "99 runs"], ["score:a", "over:b", "result:a"],
    ["score:a", "score:b", "result:a"], ["score:a"], ["score:a", "length:b", "result:a", "result:b"],
  ]) {
    await expect(writeSummary(chase, async () => JSON.stringify(invalid))).rejects.toThrow();
  }
});

test("the highest over includes extras and preserves every contributing sequence", async () => {
  const balls = [0, 0, 0, 0, 0, 4, 5, 11].map((runs, i) => ({
    seq: i + 1, over: i < 6 ? 1 : 2, wicket: null,
    score: { runs, wickets: 0, legalBalls: i < 6 ? i + 1 : i, target: 10 },
  }));
  const result = await writeSummary(balls, async () => JSON.stringify(["over:b", "score:a", "result:a"]));
  expect(result[0]).toEqual({ text: "Highest over total: 7 in over 2.", ballSeqs: [7, 8] });
});
