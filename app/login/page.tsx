import Link from "next/link";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in | Krikbuzz Live" };

export default function LoginPage() {
  return (
    <main className="grid min-h-svh place-items-center bg-[#eaf3ef] px-4 py-6 text-[#0d3330]">
      <div className="w-full max-w-md">
        <div className="overflow-hidden rounded-2xl bg-white shadow-lg shadow-emerald-950/10">
          <header className="relative flex h-24 items-center overflow-hidden bg-[#074540] px-6 text-2xl font-black italic tracking-tight text-white sm:px-9">
            Krikbuzz Live
            <svg aria-hidden="true" viewBox="0 0 156 96" className="absolute right-0 h-full">
              <path d="M14 107 98 -9h34L48 107Z M74 107 158 -9h34L108 107Z" fill="#0b6257" />
              <path d="M20 96 90 0 M60 96 130 0" stroke="#54b99d" strokeWidth="2" />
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
          <LoginForm />
        </div>
        <Link href="/" className="mx-auto mt-3 block w-fit p-3 font-semibold text-[#12655a] hover:underline">
          Watch as a guest
        </Link>
      </div>
    </main>
  );
}
