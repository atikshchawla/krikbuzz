import { expect, test } from "bun:test";
import { opening, reduceBall, scoreMetrics, type Outcome } from "@/lib/t20";

const xi = (name: string) => ({
  name, players: Array.from({ length: 11 }, (_, i) => name + (i + 1)),
});
const teams = { home: xi("A"), away: xi("B") };

test("a wide and a no-ball with a single advance attempts and only the single swaps ends", () => {
  const wide = reduceBall(teams, opening, { wides: 1 });
  expect(wide.ball).toMatchObject({
    striker: "A1", nonStriker: "A2", over: 1, attempt: 1,
    score: { legalBalls: 0, runs: 1, wickets: 0, target: null },
  });
  const single = reduceBall(teams, wide.next, { noBalls: 1, batRuns: 1 });
  expect(single.ball).toMatchObject({
    striker: "A1", attempt: 2, batRuns: 1, extras: { noBalls: 1 },
    score: { runs: 3, legalBalls: 0 },
  });
  expect(reduceBall(teams, single.next, { legByes: 1 }).ball).toMatchObject({
    striker: "A2", attempt: 3, batRuns: 0, score: { runs: 4, legalBalls: 1 },
  });
});

function play(outcomes: Outcome[], start = opening) {
  let position = start;
  return outcomes.map((outcome) => {
    const delivery = reduceBall(teams, position, outcome);
    position = delivery.next;
    return delivery;
  });
}

test("a wicket on the sixth legal ball brings in the new batter at the other end", () => {
  const balls = play([{ byes: 1 }, {}, {}, {}, {}, { wides: 1 }, { dismissal: "bowled" }, {}]);
  expect(balls[5].end).toBeUndefined();
  expect(balls[6].end).toBe("over");
  expect(balls[6].ball).toMatchObject({
    attempt: 7, wicket: { player: "A2", kind: "bowled" },
    score: { runs: 2, wickets: 1, legalBalls: 6 },
  });
  expect(balls[7].ball).toMatchObject({
    striker: "A1", nonStriker: "A3", over: 2, attempt: 1, bowler: "B8",
  });
});

test("ten wickets end a partial over and a wide can win the chase before a legal ball", () => {
  const balls = play([...Array(10).fill({ dismissal: "caught" }), { wides: 1 }]);
  expect(balls[9].end).toBe("innings");
  expect(balls[10].ball).toMatchObject({
    innings: 2, over: 1, attempt: 1, striker: "B1", bowler: "A7",
    score: { target: 1, runs: 1, legalBalls: 0, wickets: 0 },
  });
  expect(balls[10].end).toEqual({ result: "B won" });
  expect(balls[10].next).toEqual(opening);
});

test("120 legal balls set the target and a level score only ties when the chase ends", () => {
  const balls = play([{ batRuns: 1 }, ...Array(119).fill({}), { batRuns: 1 }, ...Array(119).fill({})]);
  expect(balls[119].end).toBe("innings");
  expect(balls[120].ball.score.target).toBe(2);
  expect(balls[120].end).toBeUndefined();
  expect(balls[239].end).toEqual({ result: "Tie" });
  expect(reduceBall(teams, balls[238].next, {}).ball.over).toBe(20);
  expect(play(Array(10).fill({ dismissal: "bowled" }), balls[119].next)[9].end)
    .toEqual({ result: "A won" });
});

test("a free hit survives a wide and prevents a caught dismissal", () => {
  const balls = play([{ noBalls: 1 }, { wides: 1 }, { dismissal: "caught" }, { dismissal: "bowled" }]);
  expect(balls[2].ball.wicket).toBeNull();
  expect(balls[3].ball.score).toEqual({ runs: 2, wickets: 1, legalBalls: 2, target: null });
});

test("overs count legal balls in sixes and run rate stays finite before the first legal ball", () => {
  expect(scoreMetrics({ runs: 2, legalBalls: 0 })).toEqual({ overs: "0.0", runRate: 0 });
  expect(scoreMetrics({ runs: 46, legalBalls: 23 })).toEqual({ overs: "3.5", runRate: 12 });
});
