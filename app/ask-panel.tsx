import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { canRecord, recordQuestion, startVoice, voiceConstructor, voiceError } from "./ask-voice";
import type { AskResponse } from "@/lib/contracts";
import { followUps, suggestions } from "@/lib/ask-suggestions";
import type { PanelProps } from "./match-centre";

const subscribe = () => () => {};
const serverVoice = () => null;

export function AskPanel({ feed }: PanelProps) {
  const card = feed.scorecard[feed.innings];
  const examples: string[] = [suggestions.topScorer];
  if (!card) examples.push(suggestions.extras, suggestions.runRate);
  if (card?.partnership) examples.push(suggestions.partnership);
  if (card?.batters.length) examples.push(suggestions.boundaries);
  if (card?.bowlers.length) examples.push(suggestions.bowlingFigures);
  if (feed.scorecard[1] && feed.scorecard[2]) examples.push(suggestions.compareInnings);
  return <QuestionForm key={JSON.stringify([feed.matchId, feed.gameId])} matchId={feed.matchId}
    recorded={Object.keys(feed.scorecard).map(Number)} examples={examples} />;
}

function QuestionForm({ matchId, examples, recorded }: { matchId: string; examples: string[]; recorded: number[] }) {
  const input = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [login, setLogin] = useState(false);
  const [context, setContext] = useState<string | null>(null);
  const continuations = followUps(context, recorded);
  const [result, setResult] = useState<AskResponse>();
  const [error, setError] = useState("");
  const Recognition = useSyncExternalStore(subscribe, voiceConstructor, serverVoice);
  const recordingAvailable = useSyncExternalStore(subscribe, canRecord, () => false);
  const session = useRef<ReturnType<typeof startVoice> | null>(null);
  const [phase, setPhase] = useState<"idle" | "listening" | "stopping">("idle");
  const [notice, setNotice] = useState("");
  const busy = phase !== "idle";

  useEffect(() => () => session.current?.cancel(), []);

  function cancel() {
    session.current?.cancel();
    session.current = null;
    setPhase("idle");
    setNotice("Voice input cancelled.");
  }

  function edit(value: string) {
    if (busy) cancel();
    setNotice("");
    setQuestion(value);
    setResult(undefined);
    setError("");
  }

  function listen(record = false) {
    if (pending) return;
    try {
      if (busy) {
        setPhase("stopping");
        setNotice("Finishing voice input…");
        session.current?.stop();
        return;
      }
      if (record) {
        setPhase("listening");
        setNotice("Speak now, then stop to transcribe. Recording stops after 12 seconds.");
        session.current = recordQuestion(outcome => {
          session.current = null;
          setPhase("idle");
          if ("error" in outcome) {
            setNotice(outcome.error);
            setLogin(outcome.error.startsWith("Sign in"));
            return;
          }
          edit(outcome.text);
          setNotice("Review your question, then select Ask.");
          input.current?.focus();
        }, () => { setPhase("stopping"); setNotice("Transcribing…"); });
        return;
      }
      if (!Recognition) return;
      setPhase("listening");
      setNotice("Listening… Speak your question in English.");
      session.current = startVoice(() => new Recognition(), outcome => {
        session.current = null;
        setPhase("idle");
        if ("error" in outcome) {
          setNotice(outcome.error);
          return;
        }
        edit(outcome.text.slice(0, 280));
        setNotice(outcome.text.length > 280
          ? "Only the first 280 characters fit. Review before sending."
          : "Review your question, then select Ask.");
        input.current?.focus();
      });
    } catch (cause) {
      cancel();
      setNotice(voiceError(cause instanceof Error ? cause.name : ""));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || pending || !question.trim()) return;
    setNotice("");
    setPending(true);
    setLogin(false);
    setContext(null);
    setResult(undefined);
    setError("");
    try {
      const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/ask", {
        method: "POST", headers: {
          "Content-Type": "application/json", ...(context && { "X-Ask-Context": context }),
        },
        body: JSON.stringify({ question: question.trim() }),
      });
      if (response.status === 401) setLogin(true);
      else if (!response.ok) setError("Match data is unavailable. Please try again.");
      else {
        const answer: AskResponse = await response.json();
        setResult(answer);
        if (answer.sourceSeq !== undefined) setContext(response.headers.get("X-Ask-Context"));
      }
    } catch {
      setError("Could not connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="ask-title" className="bg-surface p-5 sm:rounded-2xl sm:p-6">
      <h2 id="ask-title" className="text-2xl font-bold tracking-tight">Ask the match</h2>
      <p className="mt-1 text-sm text-muted">Ask about recorded play in this game. Specify an innings to narrow your question.</p>
      <div className="my-5 flex flex-wrap gap-2">
        {continuations.length > 0 && <p className="w-full text-sm font-bold">Ask a follow-up</p>}
        {(continuations.length ? continuations : examples).map((example) => (
          <button type="button" key={example} disabled={pending} onClick={() => {
            edit(example);
            input.current?.focus();
          }} className="min-h-11 cursor-pointer rounded-full bg-mint px-4 text-sm font-semibold text-club hover:bg-club hover:text-white focus-visible:outline-2">
            {example}
          </button>
        ))}
      </div>
      <form onSubmit={submit}>
        {(Recognition || recordingAvailable) && (
          <div className="flex flex-wrap gap-2">
            {(Recognition || busy) && <button type="button" onClick={() => listen()} disabled={pending || phase === "stopping"}
              aria-describedby="voice-status"
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-club px-3 text-sm font-bold text-club hover:bg-mint focus-visible:outline-2 disabled:opacity-60">
              <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="9" y="2" width="6" height="13" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
              </svg>
              {busy ? "Stop listening" : "Use voice"}
            </button>}
            {recordingAvailable && !busy && <button type="button" disabled={pending} onClick={() => listen(true)}
              aria-describedby="voice-status" className="min-h-11 cursor-pointer rounded-lg border border-line px-3 text-sm font-bold text-club hover:bg-mint">
              Record
            </button>}
            {busy && <button type="button" onClick={() => { cancel(); input.current?.focus(); }}
              className="min-h-11 cursor-pointer px-3 text-sm font-bold text-club underline focus-visible:outline-2">Cancel</button>}
          </div>
        )}
        <p id="voice-status" role="status" className="mt-2 mb-4 text-sm text-muted empty:hidden">
          {notice || (Recognition === null ? "" : <>
            {Recognition && "Use voice may send audio to your browser’s speech service. "}
            {recordingAvailable ? "Record sends up to 12 seconds to Cloudflare for transcription when stopped. Sign in first."
              : !Recognition && "Voice input is unavailable in this browser. Type your question below."}
          </>)}
        </p>
        <label htmlFor="ask-question" className="text-sm font-bold">Your question</label>
        <div className="mt-2 flex gap-2">
          <input ref={input} id="ask-question" value={question} onChange={(event) => edit(event.target.value)}
            disabled={pending} maxLength={280} required autoComplete="off" placeholder="What is the score?"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-edge px-3 focus:outline-2 focus:outline-field" />
          <button disabled={busy || pending || !question.trim()} className="min-h-12 cursor-pointer rounded-lg bg-club px-5 font-bold text-white hover:bg-night disabled:cursor-default disabled:bg-muted">
            Ask
          </button>
        </div>
      </form>
      <div role="status" aria-atomic="true" className="mt-4 empty:mt-0">
        {pending && <p>Checking the scorecard…</p>}
        {login && <a href="/login?panel=ask" className="font-bold text-club underline">Sign in to ask about this match</a>}
        {error && <p className="text-danger">{error}</p>}
        {result && (
          <div className="rounded-xl bg-wash p-4">
            <p className="text-lg font-semibold">{result.answer}</p>
            {result.sourceSeq !== undefined && <p className="mt-1 text-sm text-muted">Through delivery #{result.sourceSeq}</p>}
            {result.aiUnavailable && <p className="mt-2 text-sm text-muted">AI is unavailable. Basic scorecard questions still work.</p>}
          </div>
        )}
      </div>
    </section>
  );
}
