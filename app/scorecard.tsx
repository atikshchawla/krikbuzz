import { PlayerName, PlayerProfiles } from "./player-profiles";
import { Fragment } from "react";
import { PlayerOfMatch } from "./player-of-match";
import { ScoreExport } from "./score-export";
import { scoreImage } from "@/lib/score-image";
import { MatchAnalytics } from "./match-analytics";
import { Crest } from "./scoreboard";
import type { Innings } from "@/lib/contracts";
import type { Feed } from "@/lib/live-feed";
import type { Partnership } from "@/lib/scorecard";
import { scoreMetrics } from "@/lib/t20";

const batting = { R: "Runs", B: "Balls faced", "4s": "Fours", "6s": "Sixes", SR: "Strike rate" };
const bowling = { O: "Overs", M: "Maidens", R: "Runs conceded", W: "Wickets", Econ: "Economy" };

function Columns({ label, stats }: { label: string; stats: Record<string, string> }) {
  return (
    <thead className="bg-canvas text-xs text-muted sm:text-sm">
      <tr>
        <th scope="col" className="w-[38%] py-2 pl-3 text-left sm:pl-6">{label}</th>
        {Object.entries(stats).map(([short, name]) => (
          <th scope="col" key={short} aria-label={name} title={name}>{short}</th>
        ))}
      </tr>
    </thead>
  );
}

const table = "w-full text-center text-xs min-[360px]:text-sm tabular-nums sm:text-base [&_tr>:last-child]:pr-3 sm:[&_tr>:last-child]:pr-6";
const row = "wrap-anywhere py-2.5 pl-3 text-left font-semibold sm:pl-6";
const note = "block text-xs font-normal text-muted sm:text-sm";

function PartnershipSummary({ stand, complete, team }: { team: string; stand: Partnership; complete: boolean }) {
  const { pair, runs, legalBalls, extras, endedByWicket } = stand;
  const label = complete ? "Final" : endedByWicket ? "Last" : "Current";
  return (
    <div className="mx-3 mb-4 rounded-xl bg-wash p-3 text-sm tabular-nums sm:mx-6 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 className="font-bold">{label} partnership</h4>
        <p><strong>{runs} {runs === 1 ? "run" : "runs"}</strong> · {legalBalls} legal {legalBalls === 1 ? "ball" : "balls"}</p>
      </div>
      <div aria-hidden="true" className="my-2.5 flex h-1.5 overflow-hidden rounded-full bg-line">
        <span className="bg-club" style={{ flexGrow: pair[0].runs }} />
        <span className="bg-edge" style={{ flexGrow: extras }} />
        <span className="bg-field" style={{ flexGrow: pair[1].runs }} />
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
        {pair.map((batter, index) => (
          <p key={batter.name} className={index ? "col-start-3 text-right text-field" : "text-club"}>
            <span className="block wrap-anywhere font-semibold"><PlayerName team={team} name={batter.name} /></span>
            <span className="sr-only">Runs (balls faced) </span>{batter.runs} ({batter.balls})
          </p>
        ))}
        <p className="col-start-2 row-start-1 self-center text-xs text-muted">Extras {extras}</p>
      </div>
    </div>
  );
}

function InningsTables({ feed, innings }: { feed: Feed; innings: Innings }) {
  const card = feed.scorecard[innings];
  const current = innings === feed.innings;
  const team = current ? feed.battingTeam : feed.bowlingTeam;
  const opponent = current ? feed.bowlingTeam : feed.battingTeam;
  if (!card) return <p className="px-4 py-10 text-center text-muted">Waiting for the first ball.</p>;
  const { batters, bowlers, score, extras, fallOfWickets } = card;
  const { runs, wickets, legalBalls, target } = score;
  const complete = wickets === 10 || legalBalls === 120 || (target !== null && runs >= target);
  const unused = feed.lineups[innings].filter((name) => !batters.some((b) => b.name === name));
  const { wides, noBalls, byes, legByes } = extras;
  return (
    <section id={`innings-${innings}`} aria-label={team + " innings"} className="bg-surface pb-2 sm:rounded-2xl">
      <h3 className="flex flex-wrap items-baseline justify-between gap-1 px-3 py-4 text-lg font-bold tracking-tight sm:px-6 sm:text-xl">
        <span className="flex items-center gap-2"><Crest team={team} />{team} <span className="text-sm font-medium text-muted">· {innings === 1 ? "1st" : "2nd"} innings</span></span>
        <span className="tabular-nums">{runs}/{wickets} <span className="text-sm font-medium text-muted">({scoreMetrics(score).overs} ov)</span></span>
      </h3>
      {card.partnership && <PartnershipSummary team={team} stand={card.partnership} complete={!current || complete} />}
      <table className={table}>
        <caption className="sr-only">{team} batting</caption>
        <Columns label="Batter" stats={batting} />
        <tbody className="divide-y divide-line">
          {batters.map((b) => (
            <tr key={b.name}>
              <th scope="row" className={row}>
                <PlayerName team={team} name={b.name} />
                <span className={b.dismissal ? note : "block text-xs font-semibold text-field sm:text-sm"}>
                  {b.dismissal ?? "Not out"}
                </span>
              </th>
              <td className="font-bold">{b.runs}</td>
              <td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td>
              <td>{b.balls ? (100 * b.runs / b.balls).toFixed(2) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="space-y-2 border-t border-line px-3 py-3 text-sm text-muted sm:px-6">
        <p><b className="text-ink">Extras {wides + noBalls + byes + legByes}</b> · {wides} wd, {noBalls} nb, {byes} b, {legByes} lb</p>
        {unused.length > 0 && <p><b className="text-ink">{complete ? "Did not bat" : "Yet to bat"}</b> · {unused.map((name, index) => (
          <Fragment key={index + name}>{index > 0 && ", "}<PlayerName team={team} name={name} /></Fragment>
        ))}</p>}
      </div>
      {fallOfWickets.length > 0 && (
        <div className="border-t border-line px-3 py-3 text-sm sm:px-6">
          <h4 className="mb-2 font-bold">Fall of wickets</h4>
          <ol role="list" aria-label={team + " fall of wickets"}
            className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2 tabular-nums">
            {fallOfWickets.map((fall) => (
              <li key={fall.wickets} className="border-l-2 border-danger pl-2">
                <strong className="text-danger">
                  <span aria-hidden="true">{fall.runs}/{fall.wickets}</span>
                  <span className="sr-only">Wicket {fall.wickets} at {fall.runs} runs, </span>
                </strong>{" "}
                <span className="wrap-anywhere font-medium"><PlayerName team={team} name={fall.player} /></span>
                <span className={note}>{scoreMetrics(fall).overs} overs</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <table className={table}>
        <caption className="sr-only">{opponent} bowling</caption>
        <Columns label="Bowler" stats={bowling} />
        <tbody className="divide-y divide-line">
          {bowlers.map((b) => {
            const { overs, runRate } = scoreMetrics(b);
            return (
              <tr key={b.name}>
                <th scope="row" className={row}>
                  <PlayerName team={opponent} name={b.name} />
                  <span className={note}>{b.wides} wd · {b.noBalls} nb</span>
                </th>
                <td>{overs}</td><td>{b.maidens}</td><td>{b.runs}</td>
                <td className="font-bold">{b.wickets}</td>
                <td>{b.legalBalls ? runRate.toFixed(2) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export function Scorecard({ feed }: { feed: Feed }) {
  return (
    <div className="space-y-3 sm:space-y-4">
      <PlayerProfiles key={feed.gameId} feed={feed} header={
        <>
          <PlayerOfMatch feed={feed} />
          <ScoreExport image={scoreImage(feed)} />
        </>
      }>
        <MatchAnalytics feed={feed} />
        {feed.innings === 2 && <InningsTables feed={feed} innings={2} />}
        <InningsTables feed={feed} innings={1} />
      </PlayerProfiles>
    </div>
  );
}
