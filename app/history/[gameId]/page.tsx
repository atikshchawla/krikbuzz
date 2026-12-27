/* eslint-disable @next/next/no-html-link-for-pages -- History links must work independently of the client router. */
import { notFound } from "next/navigation";
import { getDb } from "@/lib/server/db/client";
import { readArchivedGame } from "@/lib/server/db/history";
import { Scorecard } from "../../scorecard";
import { MatchRecap } from "../match-recap";
import { GameTime } from "../game-time";

export default async function ArchivedScorecard({ params }: PageProps<"/history/[gameId]">) {
  const { gameId } = await params;
  const db = getDb();
  const game = await readArchivedGame(db, "demo", gameId);
  if (!game) notFound();
  const { feed, startedAt, result } = game;
  const summaries = await db.summary.findMany({
    where: { gameId, innings: { in: [1, 2] } },
    select: { innings: true, highlights: { select: { text: true } } },
  }).catch(() => []);
  return (
    <>
      <div className="px-4 sm:px-0">
        <a href="/history" className="inline-block pb-3 font-bold text-club hover:underline">← Match history</a>
        <div><GameTime start={startedAt} /></div>
        <h1 className="my-1 text-xl font-black tracking-tight sm:text-3xl">{feed.bowlingTeam} vs {feed.battingTeam}</h1>
      </div>
      <nav aria-label="Jump to scorecard" className="flex flex-wrap gap-x-5 px-4 font-bold text-club sm:px-0">
        <a className="py-3 underline" href="#innings-1">{feed.bowlingTeam} batting</a>
        <a className="py-3 underline" href="#innings-2">{feed.battingTeam} batting</a>
      </nav>
      <MatchRecap feed={feed} result={result} summaries={summaries} />
      <Scorecard feed={feed} />
    </>
  );
}
