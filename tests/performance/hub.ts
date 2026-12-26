import WebSocket from "ws";
import "../../runtime/hub";

// Observe the actual outgoing sockets only in the stress bundle. Report new
// high-water marks before the fixture forcibly kills the first hub.
let peakBytes = 0;
let sends = 0;
let peakRemainingBytes = 0;
let reported = -1;
const pending = new Set<WebSocket>();
WebSocket.prototype.send = new Proxy(WebSocket.prototype.send, {
  apply(send, socket: WebSocket, args) {
    const result = Reflect.apply(send, socket, args);
    sends++;
    const bytes = socket.bufferedAmount;
    if (!bytes && sends > 1) return result;
    peakBytes = Math.max(peakBytes, bytes);
    if (!pending.size) {
      setImmediate(() => {
        for (const client of pending) peakRemainingBytes = Math.max(peakRemainingBytes, client.bufferedAmount);
        pending.clear();
        if (peakBytes + peakRemainingBytes > reported) {
          reported = peakBytes + peakRemainingBytes;
          console.log(JSON.stringify({ hub: process.argv[2], sends, peakBytes, peakRemainingBytes }));
        }
      });
    }
    pending.add(socket);
    return result;
  },
});
