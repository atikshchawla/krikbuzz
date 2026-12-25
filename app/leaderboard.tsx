"use client";

import Link from "next/link";
import type { LeaderboardResponse } from "@/lib/contracts";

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
