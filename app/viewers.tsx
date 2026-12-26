"use client";

import { useState } from "react";
import { useAuxiliary } from "./use-auxiliary";

export function Viewers({ matchId, live }: { matchId: string; live: boolean }) {
  const [count, setCount] = useState<number | null>(null);
  useAuxiliary(matchId, "viewers", event => {
    setCount(Number.isSafeInteger(event.count) && event.count > 0 ? event.count : null);
  }, () => setCount(null));
  if (!live || count === null) return null;
  return (
    <span className="ml-auto whitespace-nowrap rounded-md bg-night/85 px-1.5 py-1 text-signal" title="Active connections, including separate tabs">
      {count.toLocaleString("en-US")} connected
    </span>
  );
}
