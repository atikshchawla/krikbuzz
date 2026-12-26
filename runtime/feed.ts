import { getDb } from "../lib/server/db/client";
import { readBalls } from "../lib/server/db/match";
import type { BallEvent, LiveEvent, LiveQuery } from "../lib/contracts";

export type FeedRequest =
  | { type: "watch" | "leave"; matchId: string }
  | ({ type: "read"; through: number } & LiveQuery);

export type FeedMessage =
  | LiveEvent
  | { type: "head"; matchId: string; seq: number }
  | { type: "page"; matchId: string; balls: BallEvent[] }
  | { type: "unavailable"; matchId: string; since?: number };

type Send = (message: FeedMessage) => void;

export function createFeed() {
  const readers = new Map<string, Map<Send, symbol>>();
  const pages = new Map<string, Promise<BallEvent[]>>();

  // Next's admin writer runs in a different process. One indexed projection
  // covers all active matches, even if its commit is the last one for a while.
  let checking = false;
  async function checkHeads() {
    if (checking || !readers.size) return;
    checking = true;
    try {
      const matches = await getDb().match.findMany({
        where: { id: { in: [...readers.keys()] } }, select: { id: true, seq: true },
      });
      for (const { id: matchId, seq } of matches) {
        for (const send of readers.get(matchId)?.keys() ?? []) send({ type: "head", matchId, seq });
      }
    } catch {
      console.error("Live sequence check failed");
    } finally {
      checking = false;
    }
  }
  const timer = setInterval(checkHeads, 450).unref();

  function leave(send: Send, matchId: string) {
    const room = readers.get(matchId);
    room?.delete(send);
    if (!room?.size) readers.delete(matchId);
  }

  async function receive(send: Send, request: FeedRequest) {
    const { matchId } = request;
    if (request.type === "leave") return leave(send, matchId);
    // A hub may leave and rejoin while its previous storage read is in flight.
    const room = readers.get(matchId) ?? new Map<Send, symbol>();
    if (request.type === "watch") {
      readers.set(matchId, room);
      room.set(send, Symbol());
    }
    const watch = room.get(send);
    if (!watch) return;
    function reply(message: FeedMessage) {
      if (room.get(send) === watch) send(message);
    }
    try {
      if (request.type === "watch") {
        const match = await getDb().match.findUniqueOrThrow({
          where: { id: matchId }, select: { seq: true },
        });
        reply({ type: "head", matchId, seq: match.seq });
      } else if (request.type === "read") {
        const { since, through } = request;
        const key = JSON.stringify([matchId, since, through]);
        let page = pages.get(key);
        if (!page) {
          page = readBalls(getDb(), matchId, since, through);
          pages.set(key, page);
          if (pages.size > 16) pages.delete(pages.keys().next().value!);
        }
        try {
          reply({ type: "page", matchId, balls: await page });
        } catch (error) {
          if (pages.get(key) === page) pages.delete(key);
          throw error;
        }
      }
    } catch {
      reply({ type: "unavailable", matchId, since: request.type === "read" ? request.since : undefined });
    }
  }

  return {
    receive,
    watched: (matchId: string) => readers.has(matchId),
    stop: () => clearInterval(timer),
    disconnect(send: Send) {
      for (const id of readers.keys()) leave(send, id);
    },
  };
}
