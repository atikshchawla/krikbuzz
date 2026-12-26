import type { BallEvent, Innings, Score } from "./contracts";

type Batter = {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string | null;
};

type Bowler = {
  name: string;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
  wides: number;
  noBalls: number;
};

export type InningsCard = {
  score: Score;
  overs: Score[];
  overConceded: number;
  batters: Batter[];
  bowlers: Bowler[];
  extras: BallEvent["extras"];
};

export type Scorecard = Partial<Record<Innings, InningsCard>>;

// Append in sequence order to a private accumulator. The live feed clones it
// before applying an event so previously rendered figures stay unchanged.
export function recordBall(card: Scorecard, ball: BallEvent) {
  const { innings, wicket, batRuns, extras, score } = ball;
  const { wides, noBalls, byes, legByes } = extras;
  const line: InningsCard = card[innings] ??= {
    score, overs: [], overConceded: 0, batters: [], bowlers: [],
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  };
  line.score = score;
  // The event identifies the new over even when it opens with a wide.
  if (ball.over >= 1 && ball.over <= 20) line.overs[ball.over - 1] = score;
  line.extras.wides += wides;
  line.extras.noBalls += noBalls;
  line.extras.byes += byes;
  line.extras.legByes += legByes;

  for (const name of [ball.striker, ball.nonStriker]) {
    let batter = line.batters.find((row) => row.name === name);
    if (!batter) {
      batter = { name, runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null };
      line.batters.push(batter);
    }
    if (name === ball.striker) {
      batter.runs += batRuns;
      if (!wides) batter.balls++;
      if (batRuns === 4) batter.fours++;
      if (batRuns === 6) batter.sixes++;
    }
    if (wicket?.player === name) {
      batter.dismissal = wicket.kind === "run out" ? wicket.kind
        : (wicket.kind === "bowled" ? "" : wicket.kind + " ") + "b " + ball.bowler;
    }
  }

  let bowler = line.bowlers.find((row) => row.name === ball.bowler);
  if (!bowler) {
    bowler = { name: ball.bowler, legalBalls: 0, maidens: 0, runs: 0, wickets: 0, wides: 0, noBalls: 0 };
    line.bowlers.push(bowler);
  }
  const conceded = batRuns + wides + noBalls;
  line.overConceded += conceded;
  bowler.runs += conceded;
  bowler.wides += wides;
  bowler.noBalls += noBalls;
  if (!wides && !noBalls) {
    bowler.legalBalls++;
    if (score.legalBalls % 6 === 0) {
      if (line.overConceded === 0) bowler.maidens++;
      line.overConceded = 0;
    }
  }
  if (wicket && wicket.kind !== "run out") bowler.wickets++;
}
