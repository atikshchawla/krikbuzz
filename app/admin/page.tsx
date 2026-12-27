import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { headers } from "next/headers";
import { adminResources } from "../api/admin/resources/snapshot";
import { ThemeControl } from "../theme-control";
import { Actions } from "./actions";

export const metadata = { title: "Admin | Krikbuzz", robots: { index: false, follow: false } };

const panel = "rounded-xl border border-line bg-surface p-4 sm:p-6";
const heading = "text-xl font-extrabold tracking-tight";
const missing = "Unavailable";

function stat(label: string, value: ReactNode) {
  return <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-line py-3 text-sm">
    <dt className="text-muted">{label}</dt><dd className="font-bold">{value ?? missing}</dd>
  </div>;
}

function utc(value: string) {
  return value.slice(0, 19).replace("T", " ") + " UTC";
}

function size(bytes: number) {
  return bytes < 1024 ? bytes + " B" : bytes < 1048576
    ? (bytes / 1024).toFixed(1) + " KiB" : (bytes / 1048576).toFixed(1) + " MiB";
}

async function Dashboard() {
  const result = await adminResources(new Request("http://localhost/admin", { headers: await headers() }));
  if (result instanceof Response) {
    return <div className={panel}>
      <h1 className={heading}>{result.status === 503 ? "Session check unavailable" : "Admin access required"}</h1>
      <a className="mt-4 inline-block font-bold text-club underline" href={result.status === 401 ? "/login" : "/"}>
        {result.status === 401 ? "Sign in" : "Return to match"}
      </a>
    </div>;
  }
  const { match, pendingCommentary, storage, ai, redis: { chat, fanout } } = result;
  return <>
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">Match operations</h1>
        <p className="mt-1 text-sm text-muted">Snapshot · {utc(result.capturedAt)}</p>
      </div>
      <Actions canSimulate={!!match} />
    </header>
    <section className="grid gap-5 rounded-xl bg-night p-5 text-white sm:grid-cols-3 sm:p-6">
      <div>
        <h2 className="text-xs font-bold uppercase tracking-widest text-signal">Demo · Sequence</h2>
        <p className="mt-2 text-3xl font-black">{match?.seq ?? missing}</p>
      </div>
      <div><h2 className="text-sm text-slate-300">Simulator lease</h2>
        <p className="mt-1 text-xl font-bold">{match ? match.leaseActive ? "Held" : "Not held" : missing}</p>
      </div>
      <div><h2 className="text-sm text-slate-300">Last delivery</h2>
        <p className="mt-1 font-bold">{match?.lastBall ? utc(match.lastBall) : match?.seq === 0 ? "No deliveries yet" : missing}</p>
      </div>
    </section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className={panel}>
        <h2 className={heading}>AI budgets</h2>
        <p className="my-3 text-sm text-muted">Shared reservations · {ai.utcDay} UTC</p>
        <table className="w-full text-right text-xs min-[370px]:text-sm">
          <thead className="text-muted"><tr><th className="text-left">Purpose</th><th>Count</th><th>Reserved</th><th>Cap</th></tr></thead>
          <tbody>{Object.entries(ai.purposes).map(([name, row]) =>
            <tr key={name} className="border-b border-line">
              <th scope="row" className="py-3 text-left capitalize">{name}</th>
              <td>{row.requests ?? "—"}</td><td>{row.reserved ?? "—"}</td><td>{row.cap}</td>
            </tr>)}</tbody>
        </table>
        <p className="mt-4 text-sm text-muted">{ai.status === "unavailable" && "Usage unavailable. "}Reservations and caps are in estimated neurons. Provider billing is unavailable.</p>
      </section>
      <section className={panel}>
        <h2 className={heading}>Redis activity</h2>
        <dl className="mt-3">
          {stat("Gateway fanout", fanout.status)}
          {"publishAttempts" in fanout && <>
            {stat("Publish attempts", fanout.publishAttempts)}
            {stat("Pressure batches", fanout.pressureBatches)}
            {stat("Fallback copies", fanout.fallbackCopies)}
          </>}
          {stat("Chat EVAL attempts", chat.evalAttempts)}
          {stat("Last chat result", chat.lastResult)}
        </dl>
        <p className="text-sm text-muted">Process-local counters. Chat since {utc(chat.since)}. {"since" in fanout && "Gateway since " + utc(fanout.since) + "."}</p>
      </section>
      <section className={panel}>
        <h2 className={heading}>Database storage</h2>
        <dl className="mt-3">{stat("Logical data", storage && size(storage.dataBytes))}{stat("Indexes", storage && size(storage.indexBytes))}</dl>
      </section>
      <section className={panel}>
        <h2 className={heading}>Match services</h2>
        <dl className="mt-3">
          {stat("Pending commentary · all matches", pendingCommentary && (pendingCommentary.more ? "100+" : pendingCommentary.count))}
          {stat("Moderation decisions", missing)}
          {stat("Active viewers / hubs", missing)}
        </dl>
      </section>
    </div>
  </>;
}

export default function Admin() {
  return <main className="mx-auto grid max-w-5xl gap-5 px-3 pb-10 tabular-nums sm:px-8">
    <nav className="flex items-center justify-between border-b border-line py-3">
      <Link replace prefetch={false} className="text-2xl font-black italic tracking-tighter" href="/">Krikbuzz <span className="text-sm font-semibold not-italic tracking-normal text-club">/ Match centre</span></Link>
      <ThemeControl />
    </nav>
    <Suspense fallback={<p role="status">Checking access…</p>}><Dashboard /></Suspense>
  </main>;
}
