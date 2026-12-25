"use client";

import { useEffect, useState } from "react";

async function api(method: string, subscription?: PushSubscription) {
  const response = await fetch("/api/push", {
    method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "Content-Type": "application/json" },
    body: subscription && JSON.stringify(subscription),
  });
  if (!response.ok) throw new Error("Push unavailable");
  return response.json();
}

async function check() {
  if (!window.isSecureContext || !("Notification" in window) ||
      !("PushManager" in window) || !("serviceWorker" in navigator)) {
    return { message: "Push isn’t supported here. On iPhone, open from the Home Screen." };
  }
  if (Notification.permission === "denied") return { message: blocked };
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) => setTimeout(reject, 8000)),
  ]);
  const subscription = await ready.pushManager.getSubscription();
  if (subscription && (await api("POST", subscription)).enabled) {
    return { message: "On for this browser", subscription };
  }
  const { publicKey } = await api("GET");
  if (!publicKey) return { message: "Alerts are unavailable on this server." };
  return { message: "Get notified even with this tab closed.", manager: ready.pushManager, publicKey };
}

const blocked = "Blocked. Allow notifications in site settings, then reload.";
type State = {
  message: string;
  manager?: PushManager;
  publicKey?: string;
  subscription?: PushSubscription;
  retry?: boolean;
};

export function WicketAlerts() {
  const [state, setState] = useState<State>({ message: "Checking availability…" });
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    check().then((result) => {
      if (active) setState(result);
    }).catch(() => {
      if (active) setState({ message: "Couldn’t check alerts.", retry: true });
    });
    return () => { active = false; };
  }, [attempt]);

  const { manager, publicKey, subscription, retry } = state;
  async function toggle() {
    setBusy(true);
    try {
      if (subscription) {
        await api("DELETE", subscription);
        await subscription.unsubscribe();
      } else if (manager && publicKey) {
        const permission = await Notification.requestPermission();
        if (permission === "denied") return setState({ message: blocked });
        if (permission !== "granted") return setState({ ...state, message: "Permission dismissed. Alerts are off." });
        const device = await manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
        await api("PUT", device);
        return setState({ message: "On for this browser", subscription: device });
      }
      setState({ message: "Checking availability…" });
      setAttempt((count) => count + 1);
    } catch {
      setState({ message: "Couldn’t confirm the change.", retry: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex items-center justify-between gap-3 bg-white px-4 py-3 sm:rounded-2xl sm:px-6">
      <div>
        <h2 className="text-sm font-bold">Wicket alerts</h2>
        <p role="status" className="mt-0.5 text-xs leading-5 text-[#49665f]">{state.message}</p>
      </div>
      {(subscription || manager || retry) && (
        <button type="button" disabled={busy} onClick={toggle}
          aria-label={retry ? "Retry wicket alerts" : subscription ? "Turn off wicket alerts" : "Turn on wicket alerts"}
          className={`min-h-11 shrink-0 cursor-pointer rounded-xl px-4 text-sm font-bold disabled:opacity-60 ${subscription
            ? "border border-[#b6d3c9] text-[#07594c]" : "bg-[#07594c] text-white"}`}>
          {busy ? "Working…" : retry ? "Retry" : subscription ? "Turn off" : "Turn on"}
        </button>
      )}
    </section>
  );
}
