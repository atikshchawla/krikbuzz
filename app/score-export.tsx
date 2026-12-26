"use client";

import { useState, useSyncExternalStore } from "react";
import type { ScoreImage } from "@/lib/score-image";
import { scorePng } from "./score-png";

const button = "min-h-11 rounded-xl px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-club disabled:opacity-60";

const subscribe = () => () => {};
function supportsSharing() {
  if (typeof window === "undefined" || !navigator.share || !navigator.canShare) return false;
  const sample = new File(["png"], "score.png", { type: "image/png" });
  return navigator.canShare({ files: [sample] });
}

const canSharePng = supportsSharing();

export function ScoreExport({ image }: { image: ScoreImage }) {
  const shareable = useSyncExternalStore(subscribe, () => canSharePng, () => false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function exportImage(share: boolean) {
    setBusy(true);
    setMessage("Preparing scorecard…");
    try {
      const file = await scorePng(image);
      if (share) {
        if (!navigator.canShare({ files: [file] })) throw new Error("File sharing unavailable");
        await navigator.share({ files: [file] });
        setMessage("");
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        link.click();
        setMessage("Download requested.");
      }
    } catch (error) {
      if (share && error instanceof DOMException && error.name === "AbortError") setMessage("");
      else setMessage(share ? "Couldn’t share. Try Download PNG." : "Couldn’t create the image. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Scorecard image" className="bg-surface px-3 py-3 sm:rounded-2xl sm:px-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto w-full text-lg min-[450px]:w-auto font-bold">Scorecard</h2>
        <button type="button" disabled={busy} className={button + " bg-club text-white"} onClick={() => exportImage(false)}>
          Download PNG
        </button>
        {shareable && (
          <button type="button" disabled={busy} className={button + " bg-wash text-club"} onClick={() => exportImage(true)}>
            Share image
          </button>
        )}
      </div>
      <p role="status" className="text-sm text-muted empty:hidden mt-2">{message}</p>
    </section>
  );
}
