import type { ViewerMessage } from "./contracts";

export const chatHistorySize = 50;

// Match the MongoDB index order even when several messages share a millisecond.
export type ChatEntry = ViewerMessage & { mineVersion?: number };

export function mergeChat(current: ChatEntry[], incoming: ViewerMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    const old = byId.get(message.id);
    const version = message.reactions?.version ?? 0;
    const latest = (old?.reactions?.version ?? 0) > version && old ? old : message;
    // A newer public count can arrive before the private PUT or history response.
    const mineVersion = old?.mineVersion ?? (old?.mine !== undefined ? old.reactions?.version ?? 0 : -1);
    if (message.mine !== undefined && version >= mineVersion) {
      byId.set(message.id, { ...latest, mine: message.mine, mineVersion: version });
    } else if (old?.mine !== undefined) {
      byId.set(message.id, { ...latest, mine: old.mine, mineVersion });
    } else byId.set(message.id, latest);
  }
  return [...byId.values()].sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? -1 : 1;
    return a.id.localeCompare(b.id);
  }).slice(-chatHistorySize);
}
