"use client";

import { chooseTheme } from "@/lib/theme";

const icons = {
  system: "M3 4h18v13H3z M8 21h8 M12 17v4",
  light: "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dark: "M21 14A9.2 9.2 0 0 1 10 3a9.2 9.2 0 1 0 11 11Z",
};

export function ThemeControl() {
  return (
    <label className="relative grid size-11 shrink-0 place-items-center rounded-full border border-edge text-ink hover:bg-wash has-focus-visible:outline-2 has-focus-visible:outline-offset-2 sm:w-32">
      {Object.entries(icons).map(([mode, path]) => (
        <span key={mode} data-mode={mode} aria-hidden="true" className="items-center gap-2 text-sm font-semibold capitalize">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={path} />
          </svg>
          <span className="hidden sm:inline">{mode}</span>
          <svg viewBox="0 0 16 16" className="hidden size-4 sm:block" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m4 6 4 4 4-4" />
          </svg>
        </span>
      ))}
      <select
        aria-label="Color theme"
        title="Color theme"
        ref={(select) => {
          if (select) select.value = document.documentElement.dataset.theme ?? "system";
        }}
        onChange={(event) => chooseTheme(event.currentTarget.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
