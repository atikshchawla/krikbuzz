import { ThemeControl } from "./theme-control";
import { cookies } from "next/headers";
import { browserFan } from "@/lib/server/auth";
import { SessionControl } from "./session-control";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/lib/server/db/client";
import { readMatchFeed } from "@/lib/server/db/match-feed";
import { ScoreLoading } from "./score-loading";
import { MatchCentre } from "./match-centre";

async function Account() {
  return <SessionControl fan={await browserFan(await cookies())} />;
}

async function Demo() {
  await connection();
  let feed;
  try {
    feed = await readMatchFeed(getDb(), "demo");
  } catch {
    return (
      <section className="mx-auto max-w-md px-5 py-16 text-center">
        <h2 className="text-xl font-bold">The score is unavailable</h2>
        <p className="mt-2 text-muted">We couldn’t load the match. Check back in a moment.</p>
        <form action="/">
          <button className="mt-5 cursor-pointer rounded-lg bg-club px-5 py-3 font-semibold text-white">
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
    <div className="min-h-svh bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center gap-1.5 px-2 min-[370px]:gap-3 min-[370px]:px-4 sm:min-h-16 sm:px-8 [&_label]:border-transparent [&_a]:border-transparent [&_a]:bg-wash">
          <h1 className="mr-auto flex shrink-0 items-center gap-1 text-xl min-[370px]:gap-2 font-black italic tracking-tighter text-ink min-[370px]:text-2xl sm:text-3xl">
            <svg viewBox="0 0 72 72" aria-hidden="true" className="size-7 -rotate-45 min-[370px]:size-8 sm:size-9">
              <circle cx="36" cy="36" r="34" fill="#b82c36" />
              <path d="M2 36a34 34 0 0 1 68 0Q36 59 2 36" fill="#fc5b55" />
              <path d="M2 36Q36 59 70 36" stroke="#fff4db" strokeWidth="3" fill="none" />
              <path d="M4 30Q36 52 68 30M4 43Q36 65 68 43" stroke="#fff4db" strokeWidth="2" strokeDasharray="4 4" fill="none" />
            </svg>
            Krikbuzz<span className="sr-only"> Live</span>
            <span aria-hidden="true" className="ml-3 hidden border-l border-line pl-5 text-base font-semibold tracking-tight text-muted not-italic md:inline">
              Match centre
            </span>
          </h1>
          <ThemeControl />
          <Suspense fallback={null}>
            <Account />
          </Suspense>
        </div>
      </header>
      <main>
        <Suspense fallback={<ScoreLoading />}>
          <Demo />
        </Suspense>
      </main>
    </div>
  );
}
