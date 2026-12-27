import { expect, test } from "bun:test";
import { startVoice } from "@/app/ask-voice";

class Recognition {
  lang = "";
  started = false;
  stopped = false;
  aborted = false;
  onresult?: (event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;
  start() { this.started = true; }
  stop() { this.stopped = true; }
  abort() { this.aborted = true; }
  say(transcript: string) {
    this.onresult?.({ results: [{ isFinal: true, 0: { transcript } }] });
  }
}

test("Stop waits for a final transcript and delivers it once", () => {
  const mic = new Recognition();
  const outcomes: unknown[] = [];
  const session = startVoice(() => mic, outcome => outcomes.push(outcome));
  expect(mic.started).toBe(true);
  session.stop();
  expect(mic.stopped).toBe(true);
  mic.say(" How many extras? ");
  mic.onend?.();
  mic.onend?.();
  expect(outcomes).toEqual([{ text: "How many extras?" }]);
});

test("Cancel ignores queued results, errors and end even after Stop", () => {
  const mic = new Recognition();
  const outcomes: unknown[] = [];
  const session = startVoice(() => mic, outcome => outcomes.push(outcome));
  session.stop();
  session.cancel();
  expect(mic.aborted).toBe(true);
  mic.say("stale");
  mic.onerror?.({ error: "aborted" });
  mic.onend?.();
  expect(outcomes).toEqual([]);
});

test("Permission denial wins over the trailing end event", () => {
  const mic = new Recognition();
  const outcomes: unknown[] = [];
  startVoice(() => mic, outcome => outcomes.push(outcome));
  mic.onerror?.({ error: "not-allowed" });
  mic.onend?.();
  expect(outcomes).toEqual([{ error: "Microphone access denied. Type your question or allow access and retry." }]);
});

test("A rejected start cannot deliver a queued transcript", () => {
  const mic = new Recognition();
  mic.start = () => { throw new DOMException("Blocked", "NotAllowedError"); };
  const outcomes: unknown[] = [];
  expect(() => startVoice(() => mic, outcome => outcomes.push(outcome))).toThrow();
  mic.say("late");
  mic.onend?.();
  expect(outcomes).toEqual([]);
});

test("desktop recognition network errors explain how to retry", () => {
  const mic = new Recognition();
  const outcomes: unknown[] = [];
  startVoice(() => mic, outcome => outcomes.push(outcome));
  mic.onerror?.({ error: "network" });
  expect(JSON.stringify(outcomes)).toContain("Record");
});

test("an unavailable device gives a microphone hint", () => {
  const mic = new Recognition();
  const outcomes: unknown[] = [];
  startVoice(() => mic, outcome => outcomes.push(outcome));
  mic.onerror?.({ error: "audio-capture" });
  expect(JSON.stringify(outcomes)).toContain("default microphone");
});
