"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuxiliary } from "./use-auxiliary";
import type { LeaderboardResponse } from "@/lib/contracts";
import type { PanelProps } from "./match-centre";

export function Leaderboard({ feed, status }: PanelProps) {
  return <GameStandings key={feed.gameId} matchId={feed.matchId} gameId={feed.gameId} status={status} />;
}

function GameStandings({ matchId, gameId, status }: { matchId: string; gameId: string; status: string }) {
  const [rows, setRows] = useState<LeaderboardResponse["standings"]>();
  const [userId, setUserId] = useState<string | null>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const updates = useRef(0);

  useAuxiliary(matchId, "leaderboard", (event) => {
    if (event.gameId !== gameId) return;
    updates.current++;
    setRows(event.standings);
    setFailed(false);
  }, () => setRevision((value) => value + 1));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const before = updates.current;
    async function load() {
      const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/leaderboard", {
        cache: "no-store", signal,
      });
      if (!response.ok) throw new Error();
      const board: LeaderboardResponse = await response.json();
      if (signal.aborted || board.gameId !== gameId || updates.current !== before) return;
      setRows(board.standings);
      setFailed(false);
    }
    void load().catch(() => {
      if (!signal.aborted && updates.current === before) setFailed(true);
    });
    void fetch("/api/auth/session", { cache: "no-store", signal })
      .then(async (response) => response.ok ? (await response.json()).user.id : null)
      .then((id) => { if (!signal.aborted) setUserId(id); })
      .catch(() => { if (!signal.aborted) setUserId(null); });
    return () => controller.abort();
  }, [matchId, gameId, revision]);

  return (
    <section className="overflow-hidden bg-white sm:rounded-2xl" aria-label="Leaderboard">
      <header className="px-4 pt-4 pb-2 sm:px-6 sm:pt-6">
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Leaderboard</h2>
        <p className="mt-1 text-sm text-[#49665f]">This game · Equal scores share a rank</p>
      </header>
      {failed ? (
        <div role="alert" className="px-4 py-3 text-sm sm:px-6">
          Couldn’t refresh standings.{" "}
          <button type="button" className="min-h-11 cursor-pointer font-bold underline"
            onClick={() => setRevision((value) => value + 1)}>Try again</button>
        </div>
      ) : !rows ? (
        <p role="status" className="px-5 py-10 text-center">Loading standings…</p>
      ) : status === "Reconnecting" && (
        <p className="px-4 pb-3 text-sm sm:px-6">Showing the last known standings.</p>
      )}
      {rows && <Standings rows={rows} userId={userId} />}
    </section>
  );
}

export function Standings({ rows, userId }: {
  rows: LeaderboardResponse["standings"];
  userId?: string | null;
}) {
  const mine = rows.find((row) => row.userId === userId);
  return (
    <>
      {userId === null && (
        <Link className="mx-4 mb-2 inline-flex min-h-11 items-center text-sm font-bold text-[#07594c] underline underline-offset-4 sm:mx-6"
          href="/login?panel=leaderboard">
          Sign in to see your rank
        </Link>
      )}
      {userId && (
        <p role="status" className="mx-4 mb-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-[#07594c] px-4 py-3 text-white tabular-nums sm:mx-6">
          <span>Your rank <b className="ml-1 text-xl">{mine ? "#" + mine.rank : "Unranked"}</b></span>
          <b className="text-xl">{mine?.points ?? 0} points</b>
        </p>
      )}
      {!rows.length ? (
        <div className="border-t border-[#e5edea] px-5 py-10 text-center">
          <h3 className="font-bold">No results yet</h3>
          <p className="mt-1 text-sm text-[#49665f]">Rankings appear after the first over with predictions is scored.</p>
        </div>
      ) : <table className="w-full table-fixed text-left text-sm tabular-nums sm:text-base">
        <caption className="sr-only">Prediction standings for this game</caption>
        <thead className="bg-[#eef4f2] text-sm text-[#49665f]">
          <tr>
            <th scope="col" className="w-16 py-3 pl-4 sm:w-20 sm:pl-6">Rank</th>
            <th scope="col" className="px-2">Fan</th>
            <th scope="col" className="w-20 pr-4 text-right sm:w-24 sm:pr-6">Points</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e5edea]">
          {rows.map((row) => (
            <tr key={row.userId} className={row === mine ? "bg-[#e0f6eb] text-[#07594c]" : ""}>
              <td className="py-3 pl-4 font-semibold sm:pl-6">
                <span className={row.rank === 1 ? "inline-grid size-7 place-items-center rounded-full bg-[#ffedb2] text-[#73490b]" : "inline-block min-w-7 text-center"}>
                  {row.rank}
                </span>
              </td>
              <th scope="row" className="px-2 py-3 font-semibold wrap-anywhere">
                <bdi>{row.name}</bdi>{row === mine && " (you)"}
              </th>
              <td className="pr-4 text-right font-bold sm:pr-6">{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>}
    </>
  );
}
