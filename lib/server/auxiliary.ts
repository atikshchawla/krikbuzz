import type { BallEvent, LiveEvent } from "../contracts";

type Auxiliary = Exclude<LiveEvent, BallEvent>;
type Publisher = (event: Auxiliary) => void;

let gateway: Publisher | undefined;

export function attachAuxiliary(publish: Publisher) {
  gateway = publish;
  return () => { gateway = undefined; };
}

// Gateway workers publish locally. The Next child uses the private IPC
// channel. A disconnected gateway must not turn a committed POST into a 500.
export function publishAuxiliary(event: Auxiliary) {
  if (gateway) return gateway(event);
  if (process.connected) process.send?.({ channel: "auxiliary", event }, (error: Error | null) => {
    if (error) console.error("Auxiliary delivery unavailable");
  });
}
