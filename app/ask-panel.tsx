import { useRef, useState, type FormEvent } from "react";
import type { AskResponse } from "@/lib/contracts";
import type { PanelProps } from "./match-centre";

const examples = ["Who is the top scorer?", "How many extras?", "What is the run rate?"];

export function AskPanel({ feed }: PanelProps) {
  return <QuestionForm key={feed.gameId} matchId={feed.matchId} />;
}

function QuestionForm({ matchId }: { matchId: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [login, setLogin] = useState(false);
  const [result, setResult] = useState<AskResponse>();
  const [error, setError] = useState("");

  function edit(value: string) {
    setQuestion(value);
    setResult(undefined);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !question.trim()) return;
    setPending(true);
    setResult(undefined);
    setError("");
    try {
      const response = await fetch("/api/matches/" + encodeURIComponent(matchId) + "/ask", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: question.trim() }),
      });
      if (response.status === 401) setLogin(true);
      else if (!response.ok) setError("Match data is unavailable. Please try again.");
      else setResult(await response.json());
    } catch {
      setError("Could not connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="ask-title" className="bg-white p-5 sm:rounded-2xl sm:p-6">
      <h2 id="ask-title" className="text-2xl font-bold tracking-tight">Ask the match</h2>
      <p className="mt-1 text-sm text-[#49665f]">Ask about recorded play in this game. Specify an innings to narrow your question.</p>
      <div className="my-5 flex flex-wrap gap-2">
        {examples.map((example) => (
          <button type="button" key={example} disabled={pending} onClick={() => {
            edit(example);
            input.current?.focus();
          }} className="min-h-11 cursor-pointer rounded-full bg-[#e6f6ef] px-4 text-sm font-semibold text-[#07594c] hover:bg-[#d0f0e1] focus-visible:outline-2">
            {example}
          </button>
        ))}
      </div>
      <form onSubmit={submit}>
        <label htmlFor="ask-question" className="text-sm font-bold">Your question</label>
        <div className="mt-2 flex gap-2">
          <input ref={input} id="ask-question" value={question} onChange={(event) => edit(event.target.value)}
            disabled={pending} maxLength={280} required autoComplete="off" placeholder="What is the score?"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-[#78908b] px-3 focus:outline-2 focus:outline-[#007760]" />
          <button disabled={pending || !question.trim()} className="min-h-12 cursor-pointer rounded-lg bg-[#07594c] px-5 font-bold text-white hover:bg-[#074540] disabled:cursor-default disabled:bg-[#526e68]">
            Ask
          </button>
        </div>
      </form>
      <div role="status" aria-atomic="true" className="mt-4 empty:mt-0">
        {pending && <p>Checking the scorecard…</p>}
        {login && <a href="/login?panel=ask" className="font-bold text-[#07594c] underline">Sign in to ask about this match</a>}
        {error && <p className="text-[#a3313d]">{error}</p>}
        {result && (
          <div className="rounded-xl bg-[#f0f8f5] p-4">
            <p className="text-lg font-semibold">{result.answer}</p>
            {result.sourceSeq !== undefined && <p className="mt-1 text-sm text-[#49665f]">Through delivery #{result.sourceSeq}</p>}
            {result.aiUnavailable && <p className="mt-2 text-sm text-[#49665f]">AI is unavailable. Basic scorecard questions still work.</p>}
          </div>
        )}
      </div>
    </section>
  );
}
