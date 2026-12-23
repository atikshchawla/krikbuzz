import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { feedSize, initialFeed } from "@/lib/live-feed";
import { getDb } from "@/lib/server/db/client";
import { readBalls, readMatch } from "@/lib/server/db/match";
import { MatchCentre } from "./match-centre";

async function Demo() {
  await connection();
  let feed;
  try {
    const db = getDb();
    const { snapshot } = await readMatch(db, "demo");
    const history = await readBalls(db, "demo", Math.max(0, snapshot.seq - feedSize), snapshot.seq);
    feed = initialFeed(snapshot, history);
  } catch {
    return (
      <section className="mx-auto max-w-md px-5 py-16 text-center">
        <h2 className="text-xl font-bold">The score is unavailable</h2>
        <p className="mt-2 text-slate-600">We couldn’t load the match. Check back in a moment.</p>
        <form action="/">
          <button className="mt-5 cursor-pointer rounded-lg bg-[#07594c] px-5 py-3 font-semibold text-white">
            Try again
          </button>
        </form>
      </section>
    );
  }
  return <MatchCentre initial={feed} />;
}

export default function Home() {
  return (
    <div className="min-h-svh bg-[#f0f5f3] text-[#103632]">
      <header className="border-b border-[#d8e5e0] bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:h-20 sm:px-8">
          <h1 className="flex items-center gap-2 text-xl font-black italic tracking-tighter text-[#074540] min-[370px]:text-2xl sm:text-3xl">
            <svg viewBox="0 0 72 72" aria-hidden="true" className="size-7 -rotate-45 min-[370px]:size-8 sm:size-10">
              <circle cx="36" cy="36" r="34" fill="#b82c36" />
              <path d="M2 36a34 34 0 0 1 68 0Q36 59 2 36" fill="#fc5b55" />
              <path d="M2 36Q36 59 70 36" stroke="#fff4db" strokeWidth="3" fill="none" />
              <path d="M4 30Q36 52 68 30M4 43Q36 65 68 43" stroke="#fff4db" strokeWidth="2" strokeDasharray="4 4" fill="none" />
            </svg>
            Krikbuzz Live
          </h1>
          <Link href="/login" className="flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-[#b5cec6] px-3 text-sm font-bold text-[#07594c] hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 min-[370px]:px-4">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="7" r="4" />
              <path d="M4 21a8 8 0 0 1 16 0" />
            </svg>
            Sign in
          </Link>
        </div>
      </header>
      <main>
        <Suspense fallback={<p role="status" className="py-16 text-center">Loading the live score…</p>}>
          <Demo />
        </Suspense>
      </main>
    </div>
  );
}
