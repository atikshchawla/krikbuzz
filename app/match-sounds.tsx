"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { BallEvent } from "@/lib/contracts";
import { outcome } from "./delivery";

export function createSoundCue() {
  let last: Pick<BallEvent, "matchId" | "seq"> | undefined;
  return (ball: BallEvent, audible: boolean) => {
    if (last?.matchId === ball.matchId && last.seq >= ball.seq) return;
    // Consume muted and hidden deliveries too, even if the preference changes.
    last = { matchId: ball.matchId, seq: ball.seq };
    if (!audible || !outcome(ball).special) return;
    return ball.wicket ? "wicket" : ball.batRuns === 6 ? "six" : "four";
  };
}

const preference = "krikbuzz.matchSounds";
const pitches = { four: [440, 660], six: [523, 1046], wicket: [392, 196] };

function play(context: AudioContext, [from, to]: number[]) {
  const start = context.currentTime;
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.frequency.setValueAtTime(from, start);
  tone.frequency.exponentialRampToValueAtTime(to, start + 0.14);
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.07, start + 0.01);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.2);
  tone.connect(volume).connect(context.destination);
  tone.start(start);
  tone.stop(start + 0.21);
  return tone;
}

export function MatchSounds({ delivery }: { delivery?: BallEvent }) {
  const [cue] = useState(createSoundCue);
  const [mode, setMode] = useState<"off" | "waiting" | "on" | "unavailable">("off");
  const context = useRef<AudioContext | null>(null);
  const playing = useRef<OscillatorNode | null>(null);
  const enabled = mode === "waiting" || mode === "on";

  function stop() {
    playing.current?.disconnect();
    playing.current = null;
  }

  function close() {
    stop();
    void context.current?.close().catch(() => {});
    context.current = null;
  }

  function unavailable() {
    close();
    setMode("unavailable");
    try {
      localStorage.removeItem(preference);
    } catch { /* Storage may be blocked. */ }
  }

  function activate() {
    if (context.current) return;
    try {
      const audio = new AudioContext();
      context.current = audio;
      setMode("on");
      void audio.resume().catch(() => {
        if (context.current === audio) unavailable();
      });
    } catch {
      unavailable();
    }
  }

  const dispose = useEffectEvent(close);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (typeof AudioContext !== "function") return setMode("unavailable");
      try {
        if (localStorage.getItem(preference) === "on") setMode("waiting");
      } catch { /* Preferences are optional in private browsing. */ }
    });
    document.addEventListener("visibilitychange", stop);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", stop);
      dispose();
    };
  }, []);

  const resume = useEffectEvent(() => {
    if (mode === "waiting") activate();
  });
  useEffect(() => {
    if (mode !== "waiting") return;
    window.addEventListener("click", resume);
    window.addEventListener("keydown", resume);
    return () => {
      window.removeEventListener("click", resume);
      window.removeEventListener("keydown", resume);
    };
  }, [mode]);

  const announce = useEffectEvent((ball: BallEvent) => {
    const audio = context.current;
    const sound = cue(ball, !document.hidden && audio?.state === "running");
    if (!audio || !sound) return;
    try {
      stop();
      playing.current = play(audio, pitches[sound]);
    } catch {
      queueMicrotask(() => {
        if (context.current === audio) unavailable();
      });
    }
  });
  useEffect(() => {
    if (delivery) announce(delivery);
  }, [delivery]);

  function toggle() {
    if (enabled) {
      close();
      setMode("off");
    } else {
      activate();
    }
    try {
      localStorage.setItem(preference, context.current ? "on" : "off");
    } catch { /* Keep the in-memory setting. */ }
  }

  return (
    <section className="bg-surface px-4 py-2 sm:rounded-2xl sm:px-6">
      <h2>
        <button type="button" role="switch" aria-checked={enabled}
          disabled={mode === "unavailable"} onClick={toggle}
          className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed">
          Match sounds
          <span aria-hidden="true" className="flex h-6 w-11 shrink-0 items-center rounded-full border border-edge p-0.5 group-aria-checked:justify-end group-aria-checked:border-transparent group-aria-checked:bg-club">
            <span className="size-4 rounded-full bg-current text-muted group-aria-checked:bg-white" />
          </span>
        </button>
      </h2>
      <p role="status" className="pb-1 text-xs leading-5 text-muted">
        {mode === "unavailable" ? "Audio unavailable in this browser."
          : mode === "waiting" ? "Tap the page or press a key to resume."
          : "Fours, sixes and wickets in this tab."}
      </p>
    </section>
  );
}
