"use client";

import { useEffect, useEffectEvent } from "react";
import type { BallEvent, LiveEvent } from "@/lib/contracts";
import type { ViewerCount } from "@/runtime/feed";

type Auxiliary = Exclude<LiveEvent, BallEvent> | ViewerCount;
type Notice = Auxiliary | { type: "open"; matchId: string };

const channel = new EventTarget();

export function notifyAuxiliary(event: Notice) {
  channel.dispatchEvent(new CustomEvent("feed", { detail: event }));
}

export function useAuxiliary<T extends Auxiliary["type"]>(
  matchId: string, type: T,
  onEvent: (event: Extract<Auxiliary, { type: T }>) => void,
  onOpen?: () => void,
) {
  const receive = useEffectEvent((message: Event) => {
    const event: Notice = (message as CustomEvent<Notice>).detail;
    if (event.matchId !== matchId) return;
    if (event.type === "open") onOpen?.();
    else if (event.type === type) onEvent(event as Extract<Auxiliary, { type: T }>);
  });
  useEffect(() => {
    channel.addEventListener("feed", receive);
    return () => channel.removeEventListener("feed", receive);
  }, []);
}
