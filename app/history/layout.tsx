import { ThemeControl } from "../theme-control";

export const metadata = { title: "Match history · Krikbuzz" };

export default function HistoryLayout({ children }: LayoutProps<"/history">) {
  return (
    <div className="min-h-svh bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Full navigation restores the live socket. */}
          <a href="/" className="py-3 font-bold text-club hover:underline">
            ← Back to live
          </a>
          <ThemeControl />
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 py-5 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}
