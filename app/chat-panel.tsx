"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { mergeChat, type ChatEntry } from "@/lib/chat-history";
import { reactionLabels, type Reaction, type ChatMessage } from "@/lib/contracts";
import type { PanelProps } from "./match-centre";
import { useAuxiliary } from "./use-auxiliary";

const choices = Object.keys(reactionLabels) as Reaction[];
const names = { clap: "Clap", heart: "Heart", fire: "Fire" };

export function ChatLog({ messages, onReply, onReact, pending }: {
  messages: ChatEntry[];
  onReply?: (message: ChatMessage) => void;
  onReact?: (id: string, choice: Reaction | null) => void;
  pending?: string;
}) {
  return (
    <ol aria-label="Recent messages, newest first" className="divide-y divide-line">
      {messages.toReversed().map((message) => {
        const { id, author, timestamp, text, quote, reactions, mine } = message;
        return (
          <li key={id} className="flex items-start gap-3 px-4 py-4 sm:px-6">
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-mint font-bold text-club">
              {Array.from(author.name)[0]}
            </span>
            <div className="min-w-0 grow wrap-anywhere">
              <div className="flex items-baseline justify-between gap-2">
                <bdi className="text-sm font-bold text-club">{author.name}</bdi>
                <time dateTime={timestamp} className="shrink-0 text-xs text-muted tabular-nums">
                  {new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </time>
              </div>
              {quote && <blockquote className="mt-2 truncate border-l-2 border-club pl-2 text-sm text-muted">
                <bdi className="font-semibold">{quote.name}</bdi> · <bdi>{quote.text}</bdi>
              </blockquote>}
              <p dir="auto" className="mt-1">{text}</p>
              <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
                {choices.map((choice) => {
                  const count = reactions?.[choice] ?? 0;
                  const selected = mine === choice;
                  const label = names[choice] + ", " + count;
                  const content = <>{reactionLabels[choice]} {count || ""}</>;
                  return onReact ? (
                    <button key={choice} aria-label={label} aria-pressed={selected} aria-disabled={!!pending}
                      className="mt-1 min-h-9 min-w-9 rounded-full px-2 hover:bg-mint aria-pressed:bg-mint aria-pressed:text-club aria-pressed:ring-1"
                      onClick={() => onReact(id, selected ? null : choice)}>{content}</button>
                  ) : count > 0 && <span key={choice} role="img" aria-label={label} className="mt-2 pr-2">{content}</span>;
                })}
                {onReply && <button className="mt-1 min-h-9 px-2 font-semibold text-club hover:underline"
                  onClick={() => onReply(message)}>Reply</button>}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ChatPanel({ feed, status }: PanelProps) {
  return <MatchChat key={feed.matchId} matchId={feed.matchId} status={status} />;
}

function MatchChat({ matchId, status }: { matchId: string; status: string }) {
  const url = "/api/matches/" + encodeURIComponent(matchId) + "/chat";
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [reply, setReply] = useState<ChatMessage>();
  const [pending, setPending] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [guest, setGuest] = useState<boolean>();
  const length = Array.from(draft).length;

  function reload() {
    setRefresh((value) => value + 1);
  }
  useAuxiliary(matchId, "chat", ({ message }) => {
    setMessages((current) => mergeChat(current, [message]));
  }, reload);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const response = await fetch(url + "?viewer=1", { cache: "no-store", signal });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      setGuest(!data.signedIn);
      setMessages((current) => mergeChat(current, data.messages));
      setHistory("ready");
    }
    void load().catch(() => { if (!signal.aborted) setHistory("error"); });
    return () => controller.abort();
  }, [url, refresh]);

  async function react(messageId: string, choice: Reaction | null) {
    if (pending) return;
    setPending(messageId);
    setError("");
    try {
      const response = await fetch(url, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, choice }),
      });
      if (response.status === 401) return setGuest(true);
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "Could not save reaction.");
      setMessages((current) => mergeChat(current, [data.message]));
    } catch {
      setError("Could not confirm reaction. Refreshing chat…");
      reload();
    } finally {
      setPending("");
    }
  }

  function selectReply(message?: ChatMessage) {
    setReply(message);
    input.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !draft.trim() || length > 280) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft, replyTo: reply?.id }),
      });
      if (response.status === 401) return setGuest(true);
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "Could not send your message.");
      setMessages((current) => mergeChat(current, [data.message]));
      setDraft("");
      setReply(undefined);
    } catch {
      setError("Could not confirm delivery. Check chat before sending again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Fan chat" className="min-w-0 bg-surface sm:rounded-2xl">
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Fan chat</h2>
        <p className="mt-1 text-sm text-muted">Public chat · Messages are moderated</p>
        {guest ? (
          <a href="/login?panel=chat" className="mt-3 inline-block rounded-full bg-club px-5 py-3 font-bold text-white">Sign in to chat or react</a>
        ) : (
          <form onSubmit={submit} className="mt-4">
            {reply && <div className="mb-2 flex items-center gap-2 rounded-lg bg-mint px-3 text-sm">
              <span role="status" className="grow truncate">Replying to <bdi className="font-bold">{reply.author.name}</bdi> · <bdi>{reply.text}</bdi></span>
              <button type="button" disabled={sending} className="min-h-10 font-semibold text-club"
                onClick={() => selectReply()}>Cancel</button>
            </div>}
            <div className="flex gap-2">
              <input ref={input} aria-label="Message" placeholder="Share your thoughts…" value={draft} readOnly={sending}
                onKeyDown={(event) => { if (event.key === "Escape" && !sending) setReply(undefined); }}
                onChange={(event) => setDraft(event.target.value)}
                className="min-w-0 grow rounded-xl border border-edge px-3 py-2 focus:outline-2 focus:outline-field" />
              <button disabled={sending || !draft.trim() || length > 280}
                className="min-h-11 rounded-xl bg-club px-4 font-bold text-white disabled:bg-muted">
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
            <div className="mt-2 flex justify-between gap-2 text-sm text-muted">
              <span role="status" className="text-danger">{length > 280 ? "Shorten your message." : error}</span>
              <span>{length}/280</span>
            </div>
          </form>
        )}
      </div>
      <div role="status" className="px-4 text-sm text-muted sm:px-6">
        {status !== "Live" && <p className="py-2">Waiting for live updates…</p>}
        {history === "error" ? <p className="py-4">Chat history unavailable. <button className="font-bold underline" onClick={reload}>Retry</button></p>
          : !messages.length && <p className="py-8 text-center">{history === "loading" ? "Loading chat…" : "No messages yet. Start the conversation."}</p>}
      </div>
      <ChatLog messages={messages} pending={pending}
        onReply={guest === false && !sending ? selectReply : undefined}
        onReact={guest === false ? react : undefined} />
    </section>
  );
}
