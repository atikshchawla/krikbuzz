# Live match feed

Open `/` on the [gateway](free-cloud-runtime.md#run-locally). The server
reads the current `demo` snapshot at request time and includes up to 36
recent attempts from this innings through that snapshot's sequence.
Guests can switch between all recent balls and highlights (fours, sixes and
wickets) or follow the sign-in link. The over strip includes extras.
The feed labels each attempt within its over, while the score counts only
legal balls.

## Scorecard and navigation

Open `/?panel=scorecard` to read both innings, newest first. On phones,
`/` and `/?panel=feed` show the recent deliveries. The links work with
Tab, Enter and browser history. Unknown panels fall back to the feed.
At 1024 CSS pixels and wider the feed stays beside the selected panel,
which defaults to the scorecard. Short landscape screens release the
sticky score so it cannot cover the available reading area.

The server finds the opening attempt of the current game and reads through
the committed snapshot cursor. It sends the two playing XIs, per-innings
figures and up to 36 recent attempts to the browser. Only the existing
ordered stream updates those figures. The chase keeps the first innings
and the next game clears both cards. The simulator reuses the same XIs.

Wides count against the bowler and skip balls faced. No-balls count as
balls faced. Neither advances legal overs. Byes and leg byes contribute
only to team runs. A completed over with no runs charged to the bowler
is a maiden. A run out adds no bowler wicket. The dash means a strike
rate or economy has no denominator yet.

### Register a panel

Import a client component in `app/match-centre.tsx` and add its entry
to `panels` when the feature is ready. The component accepts `PanelProps`
with `feed` and connection `status`. Use the existing match sequence and
game ID for refresh and reset decisions. Use `/login?panel=<id>` for a
protected action. The login form restores predictions, chat and Ask.

```tsx
{ id: "predictions", label: "Predictions", Component: PredictionsPanel },
{ id: "leaderboard", label: "Leaderboard", Component: LeaderboardPanel },
{ id: "chat", label: "Chat", Component: ChatPanel },
{ id: "ask", label: "Ask", Component: AskPanel },
```

### Local checks

Run `bun run test:unit` for scoring and rendered tables, then
`bun run test:integration` for the 241-delivery game and rollover.
Run `bun run build` before `bun run test:contract` to check the production
scorecard URL. The integration and contract suites own disposable replicas.

In a local gateway session, use Tab and Enter to switch panels and Back
to return. Confirm the score stays visible on scroll and the tables have
team-specific names in the accessibility tree. During a chase, compare
the target with the first innings total plus one. Disconnect and reconnect
to verify that the score stays visible and missed balls appear once.

The [mobile capture](images/scorecard-mobile.png) and
[desktop capture](images/scorecard-desktop.png) show the same local
chase at 47/1 after 5.1 overs. The target is 132, leaving 85 runs
from 89 balls.

## Replay and fanout

1. Open a native same-origin socket at `/ws?matchId=demo&since=42` to
   request sequence 43 onwards. Both parameters are required. Use zero
   to replay the entire match across games. A fresh browser starts from
   the server snapshot. Only committed `ball` events advance its cursor.
2. The gateway validates upgrades and alternates between two Node workers.
   Each worker registers the viewer before requesting the match's committed
   sequence. The gateway subscribes that worker before reading the sequence.
   The gateway publishes watched commits to [both Redis subscribers](free-cloud-runtime.md#redis-fanout).
   IPC carries reads, receipts, over-budget batches and fallback copies on the same host.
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

## Recovery during reconnect bursts

A watch belongs to one hub and match until the last viewer leaves or the
hub disconnects. A new watch gets a fresh identity, even on the same hub.
Late storage replies from the previous watch are discarded. If a history
read fails, the hub clears the pending cursor and closes only viewers
still waiting there (1011). A viewer who filled the gap from live balls
keeps the connection. A failed initial match lookup still affects the room.

The browser retires a socket before scheduling its retry. Late messages,
open events and retries from a stopped connection cannot change the score
or start another socket. Going offline cleans up the connection and timer.
Returning online starts a fresh connection with the last applied sequence.
The watchdog tracks ball progress, so chat cannot hide a stalled score.

Run `bun test tests/unit/feed-resilience.test.ts tests/unit/live-feed.test.ts`
after generating Prisma Client. For the two-process contract, point
`REDIS_TEST_PORT` at a disposable loopback Redis and run
`bun test tests/contract/fanout.test.ts`. Without that port the contract skips.
The fixture interrupts its own proxy connections and kills one test hub.
After restart, during Redis publish cooldown, 50 connections resume at 8,
replay 9–13, receive 15 twice before 14 at the hub, then advance through
16 exactly once in order. Two other viewers still missing ball 1 must
reconnect. This checks ordering and recovery locally. The public timing
gate remains a separate measurement.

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
- `deliveries` gives the minimum and maximum for each hub on each of
  the six measured sequences. Match `boot` and `seq` to a gateway
  `slowDelivery` log when the simulator takes at least 500 ms from
  timestamp to fanout enqueue. `writeMs` runs through the post-commit callback
  entry (including retries and scheduling), and `enqueueMs` covers synchronous
  dispatch. Neither measures socket flush. A shared spike with high
  `writeMs` points upstream of the hubs. A wide spread on one hub warrants
  checking that hub and its clients. Clock error affects both hubs.
- A failed check or a maximum at or above 1,000 ms exits nonzero. Use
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

To combine the [database delay](storage.md#delivery-latency-regression)
with settlement and a 3.2 s mock commentary provider, run the focused test
after building. Use 55 or 90 for the delay in milliseconds.

```sh
TEST_MONGO_DELAY_MS=90 bun test ./tests/contract/runtime.test.ts -t "50 viewers"
```

Each Windows loopback run below checked 300 timed receipts, five-ball
replay, history equality and restart with 25 viewers on each hub.

| Injected delay | p50 | p95 | Maximum | Five-ball replay |
| --- | --- | --- | --- | --- |
| 55 ms | 377.5 ms | 380.5 ms | 380.5 ms | 3 ms |
| 90 ms | 580.5 ms | 607.5 ms | 608.5 ms | 5 ms |

At 90 ms the slowest sequence took 604 ms through callback entry and
0 ms at millisecond resolution to enqueue. Both hubs ranged from 606.5
to 608.5 ms. These short runs exercise ordinary ticks. The separate
write test forces game rollover. Neither establishes the cause of a
public spike or measures real provider latency.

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

## Live delivery feedback

The server snapshot and replay history render without a cue. Sequence
checks happen first, so duplicate frames cannot restart the cue. Accepted
deliveries update the score immediately, independently of clock sampling.

On visible socket open and each return to a visible tab, the client requests
same-origin `/api/health` once without caching. The runtime sets
`X-Runtime-Time` after the request starts and before the response arrives.
A ball must be newer than that server timestamp. This excludes even a recent
replay from before open or tab return, without comparing device wall time
to server time.

The minimum possible age is the runtime stamp plus monotonic time since
receipt, minus the ball timestamp. The maximum adds the full round trip.
Only an interval wholly inside [0, 2000) ms qualifies. Missing, pending,
failed or slow (over 1000 ms) samples leave cues off until the next sample.
An early live ball can therefore be silent. The gateway and scorer must
share a clock. Hiding the tab or retiring the socket invalidates the sample.

Only the current delivery can light up the score, over marker and feed row.
A four, six or wicket also gets a decorative badge and one polite announcement.
The cue expires after 1.8 seconds or clears on a subsequent ball, visibility
change or disconnect. It never enters the cached scorecard. Reduced motion
keeps the badge and highlights static.

For a local check, mock the health timestamp and socket. Replay old balls and inspect
the score and empty live region. Send a current boundary, repeat its sequence
after expiry and check that the badge stays gone. Repeat with reduced motion
and confirm the scoreboard height stays fixed and the feed filters work.

[Desktop six](images/delivery-desktop.png) · [Mobile wicket](images/delivery-mobile.png)
