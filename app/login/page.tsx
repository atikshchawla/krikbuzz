import { ThemeControl } from "../theme-control";
import Link from "next/link";
import { Suspense } from "react";
import { loginPanel } from "@/lib/login-panel";
import { googleConfig } from "@/lib/server/google";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in | Krikbuzz Live" };

async function GoogleLogin({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const query = await searchParams;
  if (!googleConfig()) return null;
  const panel = loginPanel(query.panel);
  const href = "/api/auth/google/start" + (panel ? "?panel=" + panel : "");
  let message = "";
  if (query.google === "cancelled") message = "Google sign-in was cancelled. You can try again.";
  if (query.google === "failed") message = "Google sign-in failed. Try again or sign in with email.";
  if (query.google === "conflict") message = "That email already has an account. Use your original sign-in method.";
  return (
    <div className="mt-6">
      {message && <p role="status" className="mb-3 text-sm text-muted">{message}</p>}
      <a
        href={href}
        className="flex min-h-12 items-center justify-center rounded-lg border border-edge font-semibold text-ink hover:bg-wash focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-club"
      >
        Continue with Google
      </a>
      <div className="mt-5 flex items-center gap-3 text-sm text-muted">
        <span className="h-px flex-1 bg-line" />or use email<span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid min-h-svh place-items-center bg-canvas px-4 py-6 text-ink">
      <div className="w-full max-w-md">
        <div className="overflow-hidden rounded-2xl bg-surface shadow-lg shadow-night/10">
          <header className="relative flex h-24 items-center overflow-hidden bg-night px-6 text-xl min-[370px]:text-2xl font-black italic tracking-tight text-white sm:px-9">
            <span className="relative z-10">Krikbuzz Live</span>
            <svg aria-hidden="true" viewBox="0 0 156 96" className="absolute right-0 h-full">
              <path d="M14 107 98 -9h34L48 107Z M74 107 158 -9h34L108 107Z" fill="#194690" />
              <path d="M20 96 90 0 M60 96 130 0" stroke="#79f5d5" strokeWidth="2" />
              <g transform="translate(98 49) rotate(35)">
                <circle r="34" fill="#bc303e" />
                <path d="M-34 0a34 34 0 0 1 68 0Q0 20 -34 0" fill="#fb5c57" />
                <g fill="none" stroke="#fff4db" strokeWidth="2">
                  <path d="M-34 0Q0 20 34 0" />
                  <path d="M-33 -5Q0 14 33 -5M-33 6Q0 25 33 6" strokeDasharray="3 3" />
                </g>
              </g>
            </svg>
          </header>
          <LoginForm>
            <Suspense fallback={null}>
              <GoogleLogin searchParams={searchParams} />
            </Suspense>
          </LoginForm>
        </div>
        <div className="mt-3 flex items-center justify-between">
          <Link href="/" className="p-3 font-semibold text-club hover:underline">
            Watch as a guest
          </Link>
          <ThemeControl />
        </div>
      </div>
    </main>
  );
}
