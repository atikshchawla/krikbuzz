type Queue = "settlement" | "summary" | "archive";

// Hints only shorten the wait. Startup and periodic scans also cover other
// writers, missed hints, expired leases and retries after process restarts.
export function startWorker(
  queue: Queue, hints: EventTarget | undefined, processNext: () => Promise<boolean>,
  idleMs: number, busyMs: number,
) {
  let stopped = false;
  let requested = false;
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void> | undefined;

  function wake() {
    if (stopped) return;
    if (pending) {
      requested = true;
      return;
    }
    clearTimeout(timer);
    pending = run();
  }

  async function run() {
    let delay = idleMs;
    try {
      if (await processNext()) delay = busyMs;
    } catch {
      console.error(`Deferred ${queue} job`);
    }
    pending = undefined;
    if (!stopped) {
      timer = setTimeout(wake, requested ? 0 : delay).unref();
      requested = false;
    }
  }

  hints?.addEventListener(queue, wake);
  wake();
  return async () => {
    stopped = true;
    hints?.removeEventListener(queue, wake);
    clearTimeout(timer);
    await pending;
  };
}
