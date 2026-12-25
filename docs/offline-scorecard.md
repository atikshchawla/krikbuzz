# Offline scorecard

Open the match once over HTTPS or localhost. Use the browser’s install option or Add to Home Screen. The standalone launch opens the scorecard. The first visit must load the feed and finish worker installation before offline reload works.

## Storage and recovery

- The root worker fetches only the static offline document during installation, without credentials or redirects. It handles same-origin GET navigations to the match root, including panel queries. It returns network responses directly and falls back on network failure. Login, API calls, framework requests and writes bypass the handler. Nothing queues writes.
- One localStorage entry, `krikbuzz-scorecard-v1`, holds display values for both innings of the demo match, sequence and local receipt time. A lower sequence cannot replace an already saved higher one. No session, delivery history, chat, predictions or questions are stored. Storage eviction or denial leaves a retry page.
- In an open match, browser offline events hide account and interactive panels. Coming back online reconnects the socket from the applied sequence. Reloading offline opens an independent read-only document. It returns to the scorecard on an online event, manual retry or a successful 15-second foreground health check. The normal server snapshot and socket replay then restore current figures.
- Change the shell cache version in the worker when changing the offline document. Keep the root registration for future push listeners. No permission prompt, subscription or new environment variable is needed.

## Local verification

1. Run `bun test ./tests/unit/offline.test.ts ./tests/unit/live-feed.test.ts` and use the local app with a disposable seeded match.
2. Open the scorecard, wait for worker control and note the figures. Inspect Cache Storage for the single offline document. Check the manifest and 192 and 512 pixel icons.
3. Disconnect the browser or interrupt the local origin. Reload normally. Check the saved totals, batting, bowling, stale warning and local timestamp. Only retry is interactive.
4. Advance the disposable feed and reconnect. Verify automatic return to the latest figures. Repeat without reloading and inspect the WebSocket since parameter.
5. Clear the local scorecard entry and repeat the offline reload to check the empty state.

The browser check used a temporary Next fixture with the real MatchCentre and a loopback proxy serving recorded-style synthetic deliveries. Dropping all new connections preserved 10/0 at 0.2 overs on reload. Restoring the proxy with one extra four recovered 14/0 at 0.3 overs automatically. A separate simulated offline/online event pair resumed at sequence 3. The fixture used no external services.

[Mobile screenshot](images/offline-mobile.png) · [Desktop screenshot](images/offline-desktop.png)

## Rollback

Remove registration and snapshot writes. Serve a cleanup worker at the same URL to delete the Krikbuzz shell cache and unregister on activation. Clear the snapshot key from the client. Coordinate with any later push listener before removing the registration.
