import { getDb } from "../lib/server/db/client";
import { readBalls } from "../lib/server/db/match";
import type { BallEvent, LiveQuery } from "../lib/contracts";

export type FeedRequest =
  | { type: "watch" | "leave"; matchId: string }
  | ({ type: "read"; through: number } & LiveQuery);

export type FeedMessage =
  | { type: "head"; matchId: string; seq: number }
  | { type: "page"; matchId: string; balls: BallEvent[] }
  | { type: "unavailable"; matchId: string };

type Send = (message: FeedMessage) => void;

export function createFeed() {
  const readers = new Map<string, Set<Send>>();
  const pages = new Map<string, Promise<BallEvent[]>>();

  function leave(send: Send, matchId: string) {
    const room = readers.get(matchId);
    room?.delete(send);
    if (!room?.size) readers.delete(matchId);
  }

  async function receive(send: Send, request: FeedRequest) {
    const { matchId } = request;
    if (request.type === "leave") return leave(send, matchId);
    try {
      if (request.type === "watch") {
        const room = readers.get(matchId) ?? new Set<Send>();
        readers.set(matchId, room);
        room.add(send);
        const match = await getDb().match.findUniqueOrThrow({
          where: { id: matchId }, select: { seq: true },
        });
        send({ type: "head", matchId, seq: match.seq });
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
          send({ type: "page", matchId, balls: await page });
        } catch (error) {
          pages.delete(key);
          throw error;
        }
      }
    } catch {
      send({ type: "unavailable", matchId });
    }
  }

  return {
    receive,
    disconnect(send: Send) {
      for (const id of readers.keys()) leave(send, id);
    },
  };
}
