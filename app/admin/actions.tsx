"use client";

import { useEffect, useState } from "react";

export function Actions({ canSimulate }: { canSimulate: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  async function simulate() {
    if (!window.confirm("Add one delivery to the demo match now? This changes the score for everyone and can trigger notifications. The simulator may also be running.")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/matches/demo/simulate", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (response.ok || response.status === 401 || response.status === 403) {
        window.location.reload();
        return;
      }
      if (response.status === 409) {
        setError("Simulator busy. Refresh to check the latest sequence.");
        return;
      }
      throw new Error();
    } catch {
      setError("Delivery unconfirmed. Refresh before trying again.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="min-h-11 cursor-pointer rounded-lg bg-club px-4 text-sm font-bold text-white hover:underline"
        onClick={() => window.location.reload()} disabled={busy && !error}>Refresh</button>
      {canSimulate && <button className="min-h-11 cursor-pointer rounded-lg border border-edge px-3 text-sm font-bold text-club hover:bg-wash disabled:opacity-60"
        onClick={simulate} disabled={busy}>{busy && !error ? "Sending…" : "Simulate one ball"}</button>}
      {error && <p role="alert" className="basis-full text-sm text-danger">{error}</p>}
    </div>
  );
}
