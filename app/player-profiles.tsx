"use client";

import { createContext, useContext, useId, useRef, useState, type ReactNode } from "react";
import type { Feed } from "@/lib/live-feed";
import { playerProfiles } from "@/lib/player-profiles";

const OpenProfile = createContext<((team: string, name: string) => void) | null>(null);

export function PlayerName({ team, name }: { team: string; name: string }) {
  const open = useContext(OpenProfile);
  if (!open) return name;
  return (
    <button type="button" aria-haspopup="dialog" aria-label={name + ", " + team + " profile"}
      className="cursor-pointer wrap-anywhere text-left underline decoration-edge underline-offset-2 hover:text-club"
      onClick={() => open(team, name)}>
      {name}
    </button>
  );
}

export function PlayerProfiles({ feed, header, children }: { feed: Feed; header: ReactNode; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [primary, setPrimary] = useState("");
  const [comparison, setComparison] = useState("");
  const players = playerProfiles(feed);
  const first = players.find(p => p.id === primary) ?? players[0];
  if (!first) return <>{header}{children}</>;
  const second = players.find(p => p.id === comparison && p !== first);
  const selected = second ? [first, second] : [first];

  function open(team: string, name: string) {
    const player = players.find(p => p.team === team && p.name === name);
    if (!player) return;
    setPrimary(player.id);
    setComparison("");
    dialog.current?.showModal();
  }

  const select = "min-w-0 w-full rounded-lg border border-edge bg-surface px-2 py-2 text-sm font-semibold text-ink";
  return (
    <OpenProfile.Provider value={open}>
      {header}
      <div className="flex items-center justify-between gap-2 bg-surface px-3 py-3 sm:rounded-2xl sm:px-6">
        <h3 className="font-bold">Player profiles</h3>
        <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
          className="cursor-pointer rounded-lg bg-wash px-3 py-2 text-sm font-bold text-club hover:underline">
          Compare players
        </button>
      </div>
      <dialog ref={dialog} aria-labelledby={title}
        className="m-auto w-[calc(100%-1rem)] max-w-md rounded-2xl bg-surface p-3 text-ink shadow-xl backdrop:bg-night/65 sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 id={title} className="text-lg font-bold tracking-tight">{second ? "Player comparison" : "Player profile"}</h3>
          <button type="button" onClick={() => dialog.current?.close()}
            className="cursor-pointer px-2 py-2 text-sm font-bold text-club hover:underline">Close</button>
        </div>
        <div className="mb-3 grid grid-cols-2 gap-2">
          <select className={select} aria-label="Player" value={first.id}
            onChange={event => setPrimary(event.target.value)}>
            {players.map(p => <option key={p.id} value={p.id} disabled={p === second}>{p.name} · {p.team}</option>)}
          </select>
          <select className={select} aria-label="Compare with" value={second?.id ?? ""}
            onChange={event => setComparison(event.target.value)}>
            <option value="">Compare with…</option>
            {players.map(p => <option key={p.id} value={p.id} disabled={p === first}>{p.name} · {p.team}</option>)}
          </select>
        </div>
        <table className="w-full table-fixed text-center text-sm tabular-nums">
          <caption className="sr-only">Individual match figures</caption>
          <thead className="bg-wash">
            <tr>
              <th scope="col" className="w-1/3 pl-2 text-left text-muted">Match</th>
              {selected.map(p => (
                <th key={p.id} scope="col" className="wrap-anywhere p-2 text-club">
                  {p.name}<span className="block text-xs font-medium text-muted">{p.team}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(Object.keys(first.stats) as (keyof typeof first.stats)[]).map(label => (
              <tr key={label} className={label === "Wickets" ? "border-t-2 border-edge" : ""}>
                <th scope="row" className="py-1.5 pl-2 text-left font-medium text-muted">{label}</th>
                {selected.map(p => <td key={p.id} className="font-bold">{p.stats[label] ?? "—"}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">— No figure available for this match</p>
      </dialog>
      {children}
    </OpenProfile.Provider>
  );
}
