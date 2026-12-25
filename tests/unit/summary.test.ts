import { expect, test } from "bun:test";
import { writeSummary } from "@/lib/server/summary-lines";

const chase = [{
  seq: 45, over: 1, wicket: null,
  score: { runs: 1, wickets: 0, legalBalls: 0, target: 1 },
}];

test("a chase won on a wide has three distinct facts with the same source", async () => {
  expect(await writeSummary(chase, async () => '1 2 3')).toEqual([
    { text: "Final score: 1/0.", ballSeqs: [45] },
    { text: "Legal balls faced: 0.", ballSeqs: [45] },
    { text: "The target of 1 was reached.", ballSeqs: [45] },
  ]);
});

test("invented prose, unavailable facts, wrong counts and duplicate topics are rejected", async () => {
  for (const invalid of [
    "1,2,99 runs", "1,4,3", "1,1,3", "1", "1,2,3,4", "1.2.3", "0,2,3", "1,2,3 extra",
  ]) {
    await expect(writeSummary(chase, async () => invalid)).rejects.toThrow();
  }
});

test("the highest over includes extras and preserves every contributing sequence", async () => {
  const balls = [0, 0, 0, 0, 0, 4, 5, 11].map((runs, i) => ({
    seq: i + 1, over: i < 6 ? 1 : 2, wicket: null,
    score: { runs, wickets: 0, legalBalls: i < 6 ? i + 1 : i, target: 10 },
  }));
  const result = await writeSummary(balls, async () => "[4, 1, 3]");
  expect(result[0]).toEqual({ text: "Highest over total: 7 in over 2.", ballSeqs: [7, 8] });
});

test("Granite sees short numbered facts and can only select IDs, never supply the copy", async () => {
  const balls = [{ seq: 119, over: 20, wicket: { player: "A", kind: "caught" },
    score: { runs: 183, wickets: 10, legalBalls: 119, target: null } }];
  const result = await writeSummary(balls, async ({ prompt }) => {
    expect(prompt).toContain("1. Score 183/10");
    expect(prompt).toContain("3. Target 184");
    expect(prompt).toContain("only three IDs");
    expect(prompt).not.toContain("Final score:");
    expect(prompt).not.toContain("{");
    return "1,5,3";
  });
  expect(result.map(item => item.text)).toEqual([
    "Final score: 183/10.", "The first wicket fell in over 20.", "Target set: 184.",
  ]);
  const echo = '```json\n[{"score:a":"Final score: 183/10.","score:b":"The innings closed at 183/10.",';
  await expect(writeSummary(balls, async () => echo)).rejects.toThrow();
});
