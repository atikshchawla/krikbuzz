"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useOffline } from "./use-offline";
import { loginPanel } from "@/lib/login-panel";

const action = "flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border border-[#b5cec6] px-3 text-sm font-bold text-[#07594c] hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 min-[370px]:px-4";

export function SessionControl({ fan }: { fan: { id: string; name: string } | null | undefined }) {
  const offline = useOffline();
  const panel = loginPanel(useSearchParams().get("panel"));
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (pending) return;
    const controller = new AbortController();
    async function checkSession() {
      try {
        const response = await fetch("/api/auth/session", { cache: "no-store", signal: controller.signal });
        if (!response.ok && response.status !== 401) return;
        const id = response.ok ? (await response.json()).user.id : undefined;
        if (!controller.signal.aborted && (fan === undefined || id !== fan?.id)) window.location.reload();
      } catch {
        // A connection failure cannot establish that the session changed.
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("focus", checkSession);
    window.addEventListener("pageshow", restore);
    return () => {
      controller.abort();
      window.removeEventListener("focus", checkSession);
      window.removeEventListener("pageshow", restore);
    };
  }, [fan, pending]);

  async function signOut() {
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (response.ok || response.status === 401) {
        // Discard private panel state and the router cache, keeping the current URL.
        window.location.reload();
        return;
      }
    } catch {
      // Keep the control available for retry.
    }
    setPending(false);
    setFailed(true);
  }

  if (offline) return null;
  if (fan === undefined) {
    return <button className={action} onClick={() => window.location.reload()}>Retry session</button>;
  }
  if (!fan) {
    return (
      <a href={panel ? "/login?panel=" + panel : "/login"} className={action}>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="7" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
        Sign in
      </a>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-2 pl-2">
      <span className="sr-only sm:not-sr-only sm:truncate sm:text-sm sm:font-semibold">
        <span className="sr-only">Signed in as </span>{fan.name}
      </span>
      <button type="button" className={action} onClick={signOut} disabled={pending}>
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {failed && <p role="alert" className="absolute right-2 top-16 z-20 rounded bg-white p-3 text-sm text-red-800 shadow">Sign out failed. Please try again.</p>}
    </div>
  );
}
