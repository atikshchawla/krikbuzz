interface Recognition {
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult?: (event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void;
  onend?: () => void;
  onerror?: (event: { error: string }) => void;
}

export function voiceConstructor() {
  type Constructor = new () => Recognition;
  const browser = window as Window & { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function voiceError(code: string) {
  return code === "not-allowed" || code === "service-not-allowed" || code === "NotAllowedError"
    ? "Microphone access denied. Type your question or allow access and retry."
    : "Could not hear a question. Try again or type it below.";
}

type Outcome = { text: string } | { error: string };

export function startVoice(create: () => Recognition, done: (outcome: Outcome) => void) {
  const mic = create();
  let active = true;
  let text = "";
  mic.lang = "en-IN";
  mic.onresult = ({ results }) => {
    if (!active) return;
    text = Array.from(results).filter(result => result.isFinal)
      .map(result => result[0].transcript.trim()).join(" ").trim();
  };
  function finish(outcome: Outcome) {
    if (!active) return;
    active = false;
    done(outcome);
  }
  mic.onerror = ({ error }) => finish({ error: voiceError(error) });
  mic.onend = () => finish(text ? { text } : { error: voiceError("no-speech") });
  try {
    mic.start();
  } catch (error) {
    active = false;
    throw error;
  }
  return {
    stop: () => mic.stop(),
    cancel() {
      if (!active) return;
      active = false;
      mic.abort();
    },
  };
}
