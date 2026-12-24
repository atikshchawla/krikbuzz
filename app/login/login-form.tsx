"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { loginPanel } from "@/lib/login-panel";

const field = "mt-1.5 block min-h-12 w-full rounded-lg border border-slate-400 px-3 text-base font-normal outline-offset-2 focus:outline-2 focus:outline-teal-700";

function matchUrl() {
  const panel = loginPanel(new URLSearchParams(window.location.search).get("panel"));
  return panel ? "/?panel=" + panel : "/";
}

export function LoginForm({ children }: { children: ReactNode }) {
  const [signup, setSignup] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const title = signup ? "Create account" : "Sign in";
  const action = signup ? "/api/auth/signup" : "/api/auth/login";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError("");
    try {
      const response = await fetch(action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      if (response.ok) {
        // The browser keeps the HttpOnly cookie. Never persist the API token.
        window.location.replace(matchUrl());
        return;
      }
      const result = await response.json();
      setError(result.error || "Please try again.");
    } catch {
      setError("Could not connect. Check your connection and try again.");
    }
    setPending(false);
  }

  return (
    <div className="p-6 sm:p-9">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="mt-2 text-slate-600">Predict the next over, join the chat and ask about the match.</p>
      {children}
      <form method="post" action={action} onSubmit={submit} className="mt-6 space-y-4 text-sm font-semibold">
        {signup && (
          <label className="block">
            Display name
            <input className={field} name="name" autoComplete="nickname" required maxLength={80} />
          </label>
        )}
        <label className="block">
          Email
          <input className={field} type="email" name="email" autoComplete="email" required maxLength={254} />
        </label>
        <label className="block">
          Password
          <input
            key={action}
            className={field}
            type="password"
            name="password"
            autoComplete={signup ? "new-password" : "current-password"}
            required minLength={8} maxLength={128}
            aria-describedby={signup ? "password-hint" : undefined}
          />
        </label>
        {signup && <p id="password-hint" className="font-normal text-slate-600">Use 8 to 128 characters.</p>}
        {error && <p role="alert" className="text-red-800">{error}</p>}
        <button disabled={pending} className="min-h-12 w-full cursor-pointer rounded-lg bg-[#076559] text-base font-bold text-white hover:bg-[#074540] disabled:cursor-wait disabled:opacity-70">
          {pending ? (signup ? "Creating account…" : "Signing in…") : title}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-600">
        {signup ? "Already have an account?" : "New to Krikbuzz?"}{" "}
        <button
          type="button" disabled={pending}
          className="min-h-11 cursor-pointer font-bold text-[#076559] underline underline-offset-4"
          onClick={() => { setSignup(!signup); setError(""); }}
        >
          {signup ? "Sign in" : "Create account"}
        </button>
      </p>
    </div>
  );
}
