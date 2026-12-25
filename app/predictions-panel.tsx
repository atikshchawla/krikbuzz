"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { PredictionBucket, PredictionTarget } from "@/lib/contracts";
import { buckets, predictionWindow } from "@/lib/predictions";
import type { PanelProps } from "./match-centre";

type Picks = {
  target: PredictionTarget | null;
  bucket: PredictionBucket | null;
  signedIn: boolean;
  standing: { rank: number; points: number } | null;
  recent: (PredictionTarget & {
    bucket: PredictionBucket;
    runs: number;
    points: number | null;
    state: "locked" | "complete" | "void";
  })[];
};

const action = "flex min-h-12 w-full cursor-pointer items-center justify-center rounded-xl bg-[#07594c] px-4 font-bold text-white hover:bg-[#074540] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-50";

function PickForm({ url, target, picks, refresh }: {
  url: string;
  target: PredictionTarget;
  picks: Picks;
  refresh: () => void;
}) {
  const [choice, setChoice] = useState<PredictionBucket | null>(null);
  const [saved, setSaved] = useState<PredictionBucket | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const locked = picks.bucket ?? saved;

  async function submit() {
    if (!choice || pending || locked) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, bucket: choice }),
      });
      if (response.ok) setSaved(choice);
      else if (response.status === 401 || response.status === 409) {
        setError(response.status === 401 ? "Sign in again to predict." : "Picks are locked for that over.");
        refresh();
      } else throw new Error();
    } catch {
      setError("Couldn’t confirm your pick. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-5 space-y-4">
      <fieldset disabled={pending || Boolean(locked)}>
        <legend className="text-sm font-semibold">How many runs, including extras?</legend>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {buckets.map((bucket) => (
            <label key={bucket} className="grid min-h-16 cursor-pointer place-content-center rounded-xl border border-[#b5cec6] text-center text-lg font-bold tabular-nums has-checked:border-[#07594c] has-checked:bg-[#dff4ea] has-checked:text-[#07594c] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-disabled:cursor-default">
              <input type="radio" name="bucket" value={bucket} className="sr-only"
                checked={(locked ?? choice) === bucket} onChange={() => setChoice(bucket)} />
              {bucket.replace("-", "–")}
            </label>
          ))}
        </div>
      </fieldset>
      {locked ? (
        <p role="status" className="rounded-xl bg-[#e9f7ef] px-4 py-3 text-center font-bold text-[#07594c]">
          Pick locked · {locked.replace("-", "–")} runs
        </p>
      ) : picks.signedIn ? (
        <button type="button" className={action} disabled={!choice || pending} onClick={submit}>
          {pending ? "Saving…" : "Lock my pick"}
        </button>
      ) : <Link className={action} href="/login?panel=predictions">Sign in to predict</Link>}
      {error && !locked && <p role="alert" className="text-sm text-red-800">{error}</p>}
    </div>
  );
}

function OpenOver({ url, gameId, completed }: { url: string; gameId: string; completed: boolean }) {
  const [picks, setPicks] = useState<Picks>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error();
        const data: Picks = await response.json();
        if (controller.signal.aborted) return;
        setPicks(data);
        setFailed(false);
        if (data.recent.some((pick) => pick.state === "complete" && pick.points === null)) {
          timer = window.setTimeout(load, 2000);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [url, completed, revision]);

  if (failed) return (
    <div role="alert">
      Predictions are unavailable.
      <button type="button" className="min-h-11 px-2 font-bold underline" onClick={refresh}>Retry</button>
    </div>
  );
  if (!picks) return <p role="status">Checking the next over…</p>;
  const { target, recent } = picks;
  return (
    <>
      {target ? (
        <>
          <h3 className="mt-2 text-xl font-bold tracking-tight">
            {target.gameId !== gameId && "Next game · "}
            {target.innings === 1 ? "1st" : "2nd"} innings · Over {target.over}
          </h3>
          <PickForm key={[target.gameId, target.innings, target.over].join("/")}
            url={url} target={target} picks={picks} refresh={refresh} />
        </>
      ) : <p role="status">No over is open for predictions right now.</p>}
      <p className="mt-4 text-sm leading-6 text-[#49665f]">
        Picks close on the first delivery, even a wide or no-ball. Earn 10 points for the right range, 3 for a neighbouring range and 0 otherwise.
      </p>
      {picks.signedIn && (
        <Link href="/?panel=leaderboard"
          className="mt-4 flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl bg-[#e9f7ef] px-4 py-3 text-sm font-bold text-[#07594c] tabular-nums">
          <span>{picks.standing ? `Rank #${picks.standing.rank} · ${picks.standing.points} points` : "Unranked · 0 points"}</span>
          <span className="underline underline-offset-4">View leaderboard</span>
        </Link>
      )}
      {recent.length > 0 && (
        <div className="mt-6 border-t border-[#e2ebe7] pt-4">
          <h3 className="font-bold">Your recent picks</h3>
          <ul className="divide-y divide-[#e2ebe7] text-sm">
            {recent.map(({ innings, over, bucket, state, runs, points }) => (
              <li key={innings + "/" + over} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-semibold">{innings === 1 ? "1st" : "2nd"} innings · Over {over}</p>
                  <p className="text-[#49665f]">Pick {bucket.replace("-", "–")}{state === "complete" && " · " + runs + " runs"}</p>
                </div>
                <b>{state === "void" ? "Void" : state === "locked" ? "In play" : points === null ? "Scoring…" : "+" + points + " pts"}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

export function PredictionsPanel({ feed, status }: PanelProps) {
  const { matchId, gameId, innings, balls, score } = feed;
  const over = balls[0]?.over ?? 0;
  const windowKey = predictionWindow({ gameId, innings, over, ...score });
  return (
    <section aria-label="Predictions" className="bg-white px-4 py-5 sm:rounded-2xl sm:p-6">
      <h2 className="mb-2 text-sm font-bold uppercase tracking-wider text-[#07594c]">Predict the next over</h2>
      {status === "Live" ? (
        <OpenOver key={windowKey} url={"/api/matches/" + encodeURIComponent(matchId) + "/predictions"}
          gameId={gameId} completed={over > 0 && score.legalBalls === over * 6} />
      ) : <p role="status">Waiting for the live score before accepting picks.</p>}
    </section>
  );
}
