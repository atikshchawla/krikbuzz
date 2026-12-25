import type { Feed } from "./live-feed";
import type { Score } from "./contracts";
import { scoreMetrics } from "./t20";

const key = "krikbuzz-scorecard-v1";

function total(score: Score) {
  return score.runs + "/" + score.wickets + " · " + scoreMetrics(score).overs + " ov";
}

// Persist display values only. Never serialize a feed, event or page wholesale.
export function saveScorecard(feed: Feed, updated: number, storage: Pick<Storage, "getItem" | "setItem">) {
  const previous = storage.getItem(key);
  if (previous) {
    try {
      if (JSON.parse(previous).seq > feed.seq) return;
    } catch {
      // Replace an unreadable snapshot.
    }
  }
  const innings = ([2, 1] as const).flatMap((id) => {
    const card = feed.scorecard[id];
    if (!card) return [];
    const { wides, noBalls, byes, legByes } = card.extras;
    const unused = feed.lineups[id].filter(name => !card.batters.some(b => b.name === name));
    return [{
      team: id === feed.innings ? feed.battingTeam : feed.bowlingTeam,
      label: id === 1 ? "1st innings" : "2nd innings",
      total: total(card.score),
      batting: card.batters.map(b => [
        b.name, b.dismissal ?? "Not out", b.runs, b.balls, b.fours, b.sixes,
        b.balls ? (100 * b.runs / b.balls).toFixed(2) : "–",
      ]),
      bowling: card.bowlers.map(b => [
        b.name, b.wides + " wd · " + b.noBalls + " nb", scoreMetrics(b).overs,
        b.maidens, b.runs, b.wickets, b.legalBalls ? scoreMetrics(b).runRate.toFixed(2) : "–",
      ]),
      extras: "Extras " + (wides + noBalls + byes + legByes) + " · " + wides + " wd, " +
        noBalls + " nb, " + byes + " b, " + legByes + " lb",
      unused: unused.join(", "),
    }];
  });
  storage.setItem(key, JSON.stringify({
    seq: feed.seq, updated, innings, total: total(feed.score),
    batting: feed.battingTeam, bowling: feed.bowlingTeam, target: feed.score.target,
  }));
}
