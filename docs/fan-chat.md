# Fan chat

[Desktop screenshot](images/chat-desktop.png) · [Mobile screenshot](images/chat-mobile.png)

Open `/?panel=chat` on the gateway. Guests can read the latest 50 messages for
the match, across game changes. Sending as a guest offers `/login?panel=chat`.
Sign-in returns to the panel. It does not save or submit the draft.

## Contract

- Public `GET /api/matches/:id/chat` returns uncached `{messages}`, oldest first
  by timestamp and ID. Each message includes id, author (id and name), text
  and an ISO timestamp. Only the latest 50 are displayed. Older records stay
  in MongoDB. There is no pagination or deletion job.
- `POST` to the same path accepts JSON `{text}` with a bearer token or a
  same-origin session cookie. Success returns 201 and `{message}`.
  Only committed messages reach the gateway via private IPC and the existing
  match socket as `{type:"chat",matchId,message}`. Chat never moves the ball
  cursor. On reconnect the panel merges history and live arrivals by ID.
- Expect 401 for guests, 403 for invalid cookie origins, 404 for unknown
  matches, 415 for non-JSON, 400 for invalid text and 422 for abuse.
  The body limit is 8 KiB. Normalization applies NFKC, removes format
  characters and collapses whitespace. Send 1–280 Unicode code points.
- Redis counts attempts before validation, including rejected messages.
  Five slots per user across matches expire independently after ten seconds.
  A Lua script uses Redis time and distinct request IDs. The sixth attempt
  returns 429 with Retry-After in seconds. Blocked attempts do not extend the window.
- A local screen catches obvious insults. The shared model receives normalized
  text without account fields. Only an explicit ALLOW permits storage.
  BLOCK returns 422. Unknown output, a provider outage, exhausted quota or
  unavailable Redis prevents sending with a retryable 503. History remains
  available. Automated moderation can miss abuse or block legitimate comments.

## Setup and verification

Use the [gateway](free-cloud-runtime.md), [storage](storage.md),
[session settings](email-auth.md) and [AI adapter](ball-commentary.md).
Configure REDIS_URL (rediss), CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN
on the server. Redis must allow EVAL, TIME, sorted-set commands and PEXPIRE.
No schema migration is required. Only literal redis://127.0.0.1:PORT can use
plaintext for local tests.

Run a disposable Redis 8 on loopback. Set REDIS_TEST_PORT to its port for
both integration and contract tests. CI supplies this service. Without the
port, the two Redis-dependent tests skip. The contract test uses a Node
preload in a disposable runtime to simulate provider approval, rejection
and failure without real credentials. Use the normal CI sequence.

```sh
bun install --frozen-lockfile
bun run db:generate
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run build
bun run test:contract
```

For a manual check, open two viewers, send a message, verify it appears
once in both and reconnect one viewer. Confirm the message survives and
the score continues. The current gateway shares events between two local
hubs. Cross-host delivery is separate work. Roll back the web and gateway
builds together, keeping the chat collection and indexes intact.
