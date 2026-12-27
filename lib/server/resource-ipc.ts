import type { EventEmitter } from "node:events";
import type { createFanout } from "../../runtime/fanout";

type Snapshot = ReturnType<ReturnType<typeof createFanout>["snapshot"]>;
type Query = { channel: "resources"; id: string };
type Ipc = Pick<EventEmitter, "on" | "off"> & {
  connected?: boolean;
  send?: (message: Query, callback: (error: Error | null) => void) => boolean;
};

const scope = "gateway-process";
const unavailable = { scope, status: "unavailable" } as const;

// Only the authenticated route asks the parent for a snapshot. Standalone
// Next and a disconnected or stalled gateway have no observable counters.
export async function readFanout(ipc: Ipc = process) {
  if (!ipc.connected || !ipc.send) return unavailable;
  const id = crypto.randomUUID();
  return new Promise<typeof unavailable | (Snapshot & { scope: string })>(resolve => {
    const timer = setTimeout(() => finish(unavailable), 500);
    function finish(value: typeof unavailable | (Snapshot & { scope: string })) {
      clearTimeout(timer);
      ipc.off("message", receive);
      resolve(value);
    }
    function receive(message: Query & { snapshot?: Snapshot }) {
      if (message?.channel !== "resources" || message.id !== id || !message.snapshot) return;
      const { since, status, publishAttempts, pressureBatches, fallbackCopies } = message.snapshot;
      if (!["ready", "disabled", "disconnected", "backoff"].includes(status) ||
          typeof since !== "string" || !Number.isFinite(Date.parse(since)) ||
          ![publishAttempts, pressureBatches, fallbackCopies].every(n => Number.isSafeInteger(n) && n >= 0)) {
        return finish(unavailable);
      }
      finish({ scope, since: new Date(since).toISOString(), status, publishAttempts, pressureBatches, fallbackCopies });
    }
    ipc.on("message", receive);
    try {
      ipc.send!({ channel: "resources", id }, error => { if (error) finish(unavailable); });
    } catch {
      finish(unavailable);
    }
  });
}
