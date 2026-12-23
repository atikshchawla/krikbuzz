# Live match feed

Open `/` on the [gateway](free-cloud-runtime.md#run-locally). The server
reads the current `demo` snapshot at request time and includes up to 36
recent attempts from this innings through that snapshot's sequence.
Guests can switch between all recent balls and highlights (fours, sixes and
wickets) or follow the sign-in link. The over strip includes extras.
The feed labels each attempt within its over, while the score counts only
legal balls.

## Replay and fanout

1. Open a native same-origin socket at `/ws?matchId=demo&since=42` to
   request sequence 43 onwards. Both parameters are required. Use zero
   to replay the entire match across games. A fresh browser starts from
   the server snapshot. Only committed `ball` events advance its cursor.
2. The gateway validates upgrades and alternates between two Node workers.
   Each worker registers the viewer before requesting the match's committed
   sequence. The gateway subscribes that worker before reading the sequence.
   A shared gateway process sends each simulator commit to interested hubs
   over IPC. This works on one host. Cross-host Redis fanout is separate work.
3. Each hub buffers up to 128 live balls per watched match. It sends only
   the next contiguous sequence for each viewer, requesting missing ranges
   in pages of up to 128. The gateway shares the last 16 read promises
   across both hubs for immutable committed ranges. A live event arriving
   during a read advances the upper bound. Overlaps are ignored, and an
   evicted event can be read again from MongoDB.
4. Every 450 ms the gateway checks just the IDs and sequences of watched
   matches in a single query. It skips overlapping reads and does no polling
   with no viewers. This catches a lost final publish or a delivery committed
   by the separate Next.js admin route. Latency also depends on the database
   and network.
5. The hub terminates a client with over 512 KiB queued before another send.
   The browser keeps the current score visible, reconnects on a gap, close
   or 15 seconds of silence and uses exponential backoff with jitter. It
   resumes from the last applied sequence. A delivery replaces the score
   with its stored result. A new innings clears recent rows and swaps
   batting and bowling teams while the cursor continues.

## Delivery probe

On Node 22.16+ with Bun and project dependencies installed, supply the bare
HTTPS origin of a running gateway. The command also accepts loopback HTTP.
It needs no database credentials or session.

```sh
bun run probe "$ORIGIN" --50
```

Use `bun run probe http://127.0.0.1:3000` for two local viewers. The probe
uses Node's `ws` client so it can inspect the `X-Runtime-Hub` upgrade header.
An intermediary stripping this header prevents verification of the split.
The test checks real delivery and does not rely on close frames.

- The probe opens 50 persistent viewers with `--50` plus a guest who
  disconnects after a common baseline ball. It measures six subsequent
  deliveries for each persistent viewer (300 samples). After five missed
  balls the guest reconnects, catches up and receives the next live ball.
  Each stream must be contiguous and agree with public HTTP history.
- `healthMs` includes initial wake time. The fastest of three health
  requests supplies `rttMs` and `offsetMs`, the gateway clock minus the
  client request midpoint, using the millisecond `X-Runtime-Time` response
  header. Asymmetric latency can bias this estimate.
- `p50Ms`, `p95Ms` and `maxMs` measure the clock-adjusted client receipt
  time minus the simulator timestamp **before the database write**.
  This includes transaction time. A true commit-to-receipt measurement
  requires a separate post-commit timestamp. Replay is excluded.
  `replayMs` measures reconnect initiation through receipt of the fifth
  missed delivery, including handshake time.
- A failed check or a maximum above 1,000 ms exits nonzero. Use
  `--sleep` for the optional restart check described in the
  [runtime handoff](free-cloud-runtime.md#render-handoff). This bounded
  smoke test leaves full-game public latency and hosting quotas for evaluation.

## Local verification and rollback

After generating Prisma and building Next.js, run `bun run test:contract`.
The suite starts a disposable MongoDB replica, the gateway, two hub workers
and production Next.js. It exercises indexed replay, the admin route,
50 live viewers, five missed balls, restart continuity and upgrade validation.
Run `bun run test:unit` for browser state transitions and `bun run test:integration`
for storage, authentication and scoring.

A Windows loopback run with Node 22.16, Bun 1.3.11 and a MongoDB 8.0.40
replica measured 300 live receipts across 25 viewers per hub. The median
was 45.5 ms, p95 was 84.5 ms and the maximum was 86.5 ms (clock offset
−0.5 ms, round trip 9 ms). The guest caught up in 9 ms and received
the next delivery. A separate full replay from zero matched HTTP history
for 6,051 consecutive deliveries spanning 25 games. Public hosting and
Atlas latency remain unverified.

Restore the previous runtime and web build together to roll back. This
removes the live UI and returns the gateway to its earlier transport probe.
No database schema or environment variable changes are required.
