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

type Contribution = Pick<Batter, "name" | "runs" | "balls">;

export type Partnership = {
  pair: [Contribution, Contribution];
  runs: number;
  legalBalls: number;
  extras: number;
  endedByWicket: boolean;
};

type Moment = Pick<BallEvent, "innings" | "over" | "attempt" | "striker" | "bowler" | "score"> & {
  label: string;
  outcome: string;
};

export type InningsCard = {
  moments?: Moment[];
  fallOfWickets: (Pick<Score, "runs" | "wickets" | "legalBalls"> & { player: string })[];
  partnership: Partnership | null;
  score: Score;
  overs: Score[];
  overConceded: number;
  batters: Batter[];
  bowlers: Bowler[];
  extras: BallEvent["extras"];
};

export type Scorecard = Partial<Record<Innings, InningsCard>>;

function recordMoment(line: InningsCard, ball: BallEvent) {
  const { innings, over, attempt, striker, wicket, batRuns, score } = ball;
  const { wides, noBalls, byes, legByes } = ball.extras;
  const labels = [];
  if (over === 1 && attempt === 1) labels.push(innings === 1 ? "Opening ball" : "Chase begins");
  if (wicket) labels.push("Wicket");
  if (batRuns === 4 || batRuns === 6) labels.push(batRuns === 4 ? "Four" : "Six");
  const milestone = Math.floor(score.runs / 50) * 50;
  if (line.score.runs < milestone) labels.push("Team " + milestone);
  if (score.target !== null && score.runs >= score.target) labels.push("Target reached");
  else if (score.legalBalls === 120 || score.wickets === 10) {
    labels.push(innings === 1 ? "Innings break" : "Chase ends");
  }
  if (labels.length) {
    const outcome = [
      wicket && (wicket.player + " " + wicket.kind),
      batRuns && (batRuns + (batRuns === 1 ? " run" : " runs")),
      wides && (wides + " wd"), noBalls && (noBalls + " nb"),
      byes && (byes + " b"), legByes && (legByes + " lb"),
    ].filter(Boolean).join(" · ") || "Dot ball";
    (line.moments ??= []).push({ innings, over, attempt, striker, bowler: ball.bowler, score,
      label: labels.join(" · "), outcome });
  }
}

function recordPartnership(line: InningsCard, ball: BallEvent) {
  const { striker, nonStriker, batRuns, extras, wicket } = ball;
  const { wides, noBalls, byes, legByes } = extras;
  // A wicket belongs to the outgoing pair. Wait for the next event to name its replacement.
  if (!line.partnership || line.partnership.endedByWicket ||
      !line.partnership.pair.every(({ name }) => name === striker || name === nonStriker)) {
    line.partnership = {
      pair: [{ name: striker, runs: 0, balls: 0 }, { name: nonStriker, runs: 0, balls: 0 }],
      runs: 0, legalBalls: 0, extras: 0, endedByWicket: false,
    };
  }
  const stand = line.partnership;
  const [first, second] = stand.pair;
  const batter = first.name === striker ? first : second;
  batter.runs += batRuns;
  if (!wides) batter.balls++;
  const extraRuns = wides + noBalls + byes + legByes;
  stand.extras += extraRuns;
  stand.runs += batRuns + extraRuns;
  if (!wides && !noBalls) stand.legalBalls++;
  stand.endedByWicket = !!wicket;
}

// Append in sequence order to a private accumulator. The live feed clones it
// before applying an event so previously rendered figures stay unchanged.
export function recordBall(card: Scorecard, ball: BallEvent) {
  const { innings, wicket, batRuns, extras, score } = ball;
  const { wides, noBalls, byes, legByes } = extras;
  const line: InningsCard = card[innings] ??= {
    score, overs: [], overConceded: 0, batters: [], bowlers: [], partnership: null, fallOfWickets: [],
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  };
  recordMoment(line, ball);
  line.score = score;
  if (wicket && line.fallOfWickets.length < 10) {
    const { runs, wickets, legalBalls } = score;
    line.fallOfWickets.push({ player: wicket.player, runs, wickets, legalBalls });
  }
  recordPartnership(line, ball);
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
