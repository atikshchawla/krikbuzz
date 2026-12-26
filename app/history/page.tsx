import Link from "next/link";
import { getDb } from "@/lib/server/db/client";
import { readHistory } from "@/lib/server/db/history";
import { GameTime } from "./game-time";

export default async function History({ searchParams }: PageProps<"/history">) {
  const { before } = await searchParams;
  const { games, next } = await readHistory(getDb(), "demo", typeof before === "string" ? before : undefined);
  return (
    <>
      <h1 className="px-4 text-2xl font-black tracking-tight sm:px-0 sm:text-3xl">Match history</h1>
      {games.length === 0 && (
        <p className="bg-surface p-5 text-muted sm:rounded-2xl">
          {before ? "No older games found." : "Completed games will appear here when the next game starts."}
        </p>
      )}
      <ul className="divide-y divide-line bg-surface sm:rounded-2xl">
        {games.map(game => (
          <li key={game.id}>
            <Link href={`/history/${game.id}`} prefetch={false}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-4 hover:bg-wash focus-visible:-outline-offset-4 sm:px-6">
              <div>
                <GameTime start={game.startedAt} />
                <h2 className="mt-1 font-bold sm:text-lg">{game.home.name} <span className="font-normal text-muted">vs</span> {game.away.name}</h2>
                <p className="text-sm font-semibold text-field">{game.result}</p>
              </div>
              <span className="text-sm font-bold text-club">Scorecard →</span>
            </Link>
          </li>
        ))}
      </ul>
      <nav aria-label="History pages" className="flex justify-between px-4 font-bold text-club sm:px-0">
        {before && <Link href="/history" prefetch={false} className="py-3 hover:underline">← Latest games</Link>}
        {next && <Link href={`/history?before=${next}`} prefetch={false} className="ml-auto py-3 hover:underline">Older games →</Link>}
      </nav>
    </>
  );
}
