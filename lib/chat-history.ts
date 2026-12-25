import type { ChatMessage } from "./contracts";

export const chatHistorySize = 50;

// Match the MongoDB index order even when several messages share a millisecond.
export function mergeChat(current: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? -1 : 1;
    return a.id.localeCompare(b.id);
  }).slice(-chatHistorySize);
}
