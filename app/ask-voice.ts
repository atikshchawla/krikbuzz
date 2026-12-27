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
  if (["network", "service-not-allowed", "language-not-supported"].includes(code)) {
    return "Browser speech recognition is unavailable. Try Record or type your question.";
  }
  if (["audio-capture", "NotFoundError", "NotReadableError"].includes(code)) {
    return "Check your default microphone and close other apps using it, then retry.";
  }
  return code === "not-allowed" || code === "NotAllowedError"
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

export function canRecord() {
  return !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" &&
    typeof OfflineAudioContext !== "undefined";
}

export function recordQuestion(done: (result: Outcome) => void, stopping: () => void) {
  const controller = new AbortController();
  const { signal } = controller;
  let recorder: MediaRecorder | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let stream: MediaStream | undefined;
  const release = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach(track => track.stop());
  };
  function finish(outcome: Outcome) {
    if (signal.aborted) return;
    controller.abort();
    release();
    done(outcome);
  }
  function stop() {
    if (!recorder) return finish({ error: "Recording stopped." });
    if (recorder.state === "recording") {
      stopping();
      recorder.stop();
    }
    release();
  }
  void navigator.mediaDevices.getUserMedia({ audio: true }).then(source => {
    stream = source;
    if (signal.aborted) return release();
    recorder = new MediaRecorder(source);
    const parts: Blob[] = [];
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.onerror = () => finish({ error: voiceError("audio-capture") });
    recorder.onstop = async () => {
      release();
      if (signal.aborted) return;
      try {
        const context = new OfflineAudioContext(1, 192000, 16000);
        const audio = await context.decodeAudioData(await new Blob(parts).arrayBuffer());
        const samples = audio.getChannelData(0).subarray(0, 192000);
        if (samples.length < 8000 || !samples.some(x => Math.abs(x) > 0.005)) {
          return finish({ error: voiceError("no-speech") });
        }
        const body = Int16Array.from(samples, x => Math.max(-1, Math.min(1, x)) * 32767);
        const response = await fetch("/api/voice", {
          method: "POST", headers: { "Content-Type": "audio/pcm" }, body, signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
        });
        if (response.status === 401) return finish({ error: "Sign in to transcribe a recording." });
        if (!response.ok) throw new Error();
        finish({ text: (await response.json()).text });
      } catch {
        finish({ error: "Transcription unavailable. Retry or type your question." });
      }
    };
    recorder.start();
    timer = setTimeout(stop, 12000);
  }).catch(error => finish({ error: voiceError(error.name) }));
  return { stop, cancel() { controller.abort(); release(); } };
}
