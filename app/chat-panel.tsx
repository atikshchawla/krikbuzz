"use client";

import { useEffect, useState, type FormEvent } from "react";
import { mergeChat } from "@/lib/chat-history";
import type { ChatMessage } from "@/lib/contracts";
import type { PanelProps } from "./match-centre";
import { useAuxiliary } from "./use-auxiliary";

export function ChatLog({ messages }: { messages: ChatMessage[] }) {
  return (
    <ol aria-label="Recent messages, newest first" className="divide-y divide-[#e5edea]">
      {messages.toReversed().map(({ id, author, timestamp, text }) => (
        <li key={id} className="flex items-start gap-3 px-4 py-4 sm:px-6">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-[#dff4ea] font-bold text-[#07594c]">
            {Array.from(author.name)[0]}
          </span>
          <div className="min-w-0 grow wrap-anywhere">
            <div className="flex items-baseline justify-between gap-2">
              <bdi className="text-sm font-bold text-[#07594c]">{author.name}</bdi>
              <time dateTime={timestamp} className="shrink-0 text-xs text-[#49665f] tabular-nums">
                {new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </time>
            </div>
            <p dir="auto" className="mt-1">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ChatPanel({ feed: { matchId }, status }: PanelProps) {
  const url = "/api/matches/" + encodeURIComponent(matchId) + "/chat";
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<"loading" | "ready" | "error">("loading");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [guest, setGuest] = useState(false);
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
      const response = await fetch(url, { cache: "no-store", signal });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (signal.aborted) return;
      setMessages((current) => mergeChat(current, data.messages));
      setHistory("ready");
    }
    void load().catch(() => { if (!signal.aborted) setHistory("error"); });
    return () => controller.abort();
  }, [url, refresh]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !draft.trim() || length > 280) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft }),
      });
      if (response.status === 401) return setGuest(true);
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "Could not send your message.");
      setMessages((current) => mergeChat(current, [data.message]));
      setDraft("");
    } catch {
      setError("Could not confirm delivery. Check chat before sending again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Fan chat" className="min-w-0 bg-white sm:rounded-2xl">
      <div className="border-b border-[#e2ebe7] px-4 py-4 sm:px-6">
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Fan chat</h2>
        <p className="mt-1 text-sm text-[#49665f]">Public chat · Messages are moderated</p>
        {guest ? (
          <a href="/login?panel=chat" className="mt-3 inline-block rounded-full bg-[#07594c] px-5 py-3 font-bold text-white">Sign in to send a message</a>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div className="flex gap-2">
              <input aria-label="Message" placeholder="Share your thoughts…" value={draft} readOnly={sending}
                onChange={(event) => setDraft(event.target.value)}
                className="min-w-0 grow rounded-xl border border-[#aec4be] px-3 py-2 focus:outline-2 focus:outline-[#007760]" />
              <button disabled={sending || !draft.trim() || length > 280}
                className="min-h-11 rounded-xl bg-[#07594c] px-4 font-bold text-white disabled:bg-[#536d65]">
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
            <div className="mt-2 flex justify-between gap-2 text-sm text-[#49665f]">
              <span role="status" className="text-[#a02439]">{length > 280 ? "Shorten your message." : error}</span>
              <span>{length}/280</span>
            </div>
          </form>
        )}
      </div>
      <div role="status" className="px-4 text-sm text-[#49665f] sm:px-6">
        {status !== "Live" && <p className="py-2">Waiting for live updates…</p>}
        {history === "error" ? <p className="py-4">Chat history unavailable. <button className="font-bold underline" onClick={reload}>Retry</button></p>
          : !messages.length && <p className="py-8 text-center">{history === "loading" ? "Loading chat…" : "No messages yet. Start the conversation."}</p>}
      </div>
      <ChatLog messages={messages} />
    </section>
  );
}
