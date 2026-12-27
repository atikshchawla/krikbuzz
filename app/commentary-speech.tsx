import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { displayCommentary, type CommentaryLanguage } from "@/lib/commentary-display";
import type { BallEvent } from "@/lib/contracts";

// BallList remounts for each match, game and innings.
export function createSpeechCue() {
  let last = -1;
  return (ball: BallEvent, audible: boolean, language: CommentaryLanguage, line?: string) => {
    if (ball.seq <= last) return;
    last = ball.seq;
    if (!audible) return;
    const { text } = displayCommentary(ball, language, line);
    return { text, lang: language === "hi" ? "hi-IN" : "en-IN" };
  };
}

const subscribe = () => () => {};
const supported = () => !!window.speechSynthesis && typeof window.SpeechSynthesisUtterance === "function";

function stop(active: { current: SpeechSynthesisUtterance | null }) {
  if (!active.current) return;
  active.current = null;
  window.speechSynthesis.cancel();
}

export function CommentarySpeech({ ball, language, line }: {
  ball?: BallEvent; language: CommentaryLanguage; line?: string;
}) {
  const available = useSyncExternalStore(subscribe, supported, () => false);
  const [enabled, setEnabled] = useState(false);
  const [cue] = useState(createSpeechCue);
  const active = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (!enabled) return;
    function hide() {
      if (document.hidden) stop(active);
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop(active);
    };
  }, [enabled]);

  useEffect(() => {
    if (!ball) return;
    const message = cue(ball, enabled && available && !document.hidden, language, line);
    if (!message) return;
    try {
      stop(active);
      const utterance = new SpeechSynthesisUtterance(message.text);
      // Let the browser choose a compatible voice, including while voices load.
      utterance.lang = message.lang;
      utterance.onend = () => {
        if (active.current === utterance) active.current = null;
      };
      utterance.onerror = () => {
        if (active.current !== utterance) return;
        active.current = null;
        setEnabled(false);
      };
      active.current = utterance;
      window.speechSynthesis.speak(utterance);
    } catch {
      active.current = null;
      setEnabled(false);
    }
  }, [available, ball, cue, enabled, language, line]);

  return (
    <button type="button" role="switch" aria-checked={enabled} disabled={!available}
      title={available ? "Read new live deliveries aloud" : "Speech unavailable in this browser"}
      onClick={() => {
        if (enabled) stop(active);
        setEnabled(!enabled);
      }}
      className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-semibold focus-visible:outline-2 disabled:text-muted">
      Read aloud
      <span aria-hidden="true" className={`rounded-full p-1 w-9 ${enabled ? "bg-club" : "bg-muted"}`}>
        <span className={`block size-3 rounded-full bg-white ${enabled ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}
