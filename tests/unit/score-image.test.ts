import { expect, test } from "bun:test";
import { scoreImage } from "@/lib/score-image";

const match = {
  battingTeam: "Hawks", bowlingTeam: "Foxes", innings: 1 as const,
  score: { runs: 79, wickets: 2, legalBalls: 53, target: null },
  scorecard: {}, gameId: "excluded", lineups: { 1: ["excluded"] },
};

test("exports only public score lines in batting order, including a pending chase", () => {
  expect(scoreImage(match)).toEqual({
    first: { team: "Hawks", total: "79/2", overs: "8.5 ov" },
    second: { team: "Foxes", total: "Yet to bat", overs: "" },
    context: "First innings",
  });
});

const chase = {
  ...match, innings: 2 as const, scorecard: { 1: { score: { ...match.score, legalBalls: 120 } } },
  score: { runs: 79, wickets: 8, legalBalls: 119, target: 80 },
};

test("keeps the first innings with the defending side and counts legal balls", () => {
  expect(scoreImage(chase)).toEqual({
    first: { team: "Foxes", total: "79/2", overs: "20.0 ov" },
    second: { team: "Hawks", total: "79/8", overs: "19.5 ov" },
    context: "1 needed from 1 ball",
  });
});

test("final results distinguish a tie, defence and winning chase", () => {
  const result = (runs: number, wickets: number, legalBalls: number) =>
    scoreImage({ ...chase, score: { runs, wickets, legalBalls, target: 80 } }).context;
  expect(result(79, 8, 120)).toBe("Match tied");
  expect(result(78, 10, 112)).toBe("Foxes won by 1 run");
  expect(result(81, 8, 119)).toBe("Hawks won by 2 wickets");
});

test("a missing first card during a chase never labels the defending team yet to bat", () => {
  expect(scoreImage({ ...chase, scorecard: {} }).first).toEqual({
    team: "Foxes", total: "79 runs", overs: "",
  });
});
