# Resource usage

## Admin dashboard

Sign in as an admin and open `/admin` directly. The page and API share the
same request-time authorization and snapshot reader. The streamed page can
return HTTP 200 with an access message alone. No dashboard data is rendered
on denial. Refresh reloads the page and rechecks access. There is no polling.

**Simulate one ball** asks for confirmation before posting once to
`/api/matches/demo/simulate`. A delivery changes the shared score and can
trigger wicket notifications. Automatic play may advance the sequence too.
A timeout leaves the outcome unknown. Refresh and check before trying again.

## GET /api/admin/resources

Send the usual admin session cookie or bearer token. All responses use
`Cache-Control: no-store`. Guests get 401, fans 403 and failed session
verification 503. Only authenticated admins receive the 200 JSON snapshot.
Individual sources can degrade independently. After authorization, the
reader queries the daily ledger, requests private gateway IPC and reads
the metrics below. It never probes Redis or calls the AI provider.

- `capturedAt` records snapshot assembly in UTC. Reads are independent.
- `match` uses a demo ID lookup and at most one indexed delivery lookup.
  `seq` counts attempts across games. `leaseActive` means the lease has
  time left. It cannot prove a worker is healthy. `lastBall` is the UTC
  delivery timestamp or null before play or when the lookup fails.
- `pendingCommentary` covers all unfinished commentary jobs, including
  retries and leased work across matches. An indexed aggregation stops at
  101 matches and returns at most 100 as `count`, with `more` for overflow.
- `storage` reports logical `dataBytes` and `indexBytes` from MongoDB
  dbStats. Both dbStats and the job aggregation use a 1 s server time limit.
  Missing permissions or failed reads yield null for the affected metric.
- Gateway IPC omits viewer and hub totals. Moderation verdicts are not
  persisted. The dashboard marks these counts unavailable.
- `providerBilling` is always null. Provider charges, remaining free tier,
  account-wide activity and actual token consumption are unavailable.
- `ai` has `scope: "database"`, `utcDay` (YYYY-MM-DD), `status` and
  `unit: "estimated-neurons"`. Each entry in `ai.purposes` has `requests`,
  `reserved` and `cap`. The internal daily caps are commentary 1200, chat
  2500, ask 2500 and summary 1800. Requests count accepted app reservations
  across processes sharing this database, including subsequent failures.
  Reserved units use the generator's conservative estimate. At midnight UTC
  the query switches to the new day's keys. With status `available`, absent
  rows count as zero. With `unavailable`, both counts are null and caps remain.
- `redis.fanout` has `scope: "gateway-process"`. Its publisher status is
  `disabled`, `disconnected`, `backoff` or `ready`. This describes the local
  publisher, without checking subscribers or provider health. `publishAttempts`
  counts PUBLISH calls including rejections. `pressureBatches` counts batches
  sent directly over IPC when credits run out. `fallbackCopies` counts each
  missing hub sent a fallback during outages, backoff or missed acknowledgements.
  Standalone Next, IPC errors or no reply within 500 ms yield only scope and
  `status: "unavailable"`. Treat missing counters as unknown.
- `redis.chat` has `scope: "next-process"`. `evalAttempts` counts one EVAL
  attempt per limiter call reaching Redis client evaluation, including failures
  and rate limits. `lastResult` is `idle` until a completion, then `allowed`,
  `limited` or `error`. It says nothing about current connectivity.

Each observable Redis source reports `since` as an ISO timestamp for counter
initialization. Counters reset on process restart and span UTC days. They
exclude other instances, Lua subcommands, subscriptions and connection setup.
Do not add fallback copies to command attempts or infer billing from these values.

## Day 4 resource measurements

Run `bun test ./tests/unit/resource-workers.test.ts ./tests/unit/resource-fanout.test.ts`
after client generation. Counts below use Bun 1.3.11, simulated elapsed time
and mocked Prisma and Redis boundaries. Baseline was 2328a6a with the same
workload and a publisher injection point for counting. These are application
calls, not network round trips, billed commands or cloud performance samples.

| Workload | Before | After |
| --- | ---: | ---: |
| Empty settlement queue, startup through 60 seconds inclusive | 61 reads | 21 reads |
| Empty summary queue with AI enabled, same window | 20 findAndModify calls | 5 calls |
| Watched hour, 1,440 and 1,200 separate flushes at ball and commentary cadences | 2,640 PUBLISH | 375 PUBLISH |
| Batches delivered per simulated hub | 2,640 | 2,640 |

The empty workers scheduled 68% fewer database calls. An empty claim does
not change a document. The simulator still commits every 2.5 seconds while
awake. Real overs add immediate settlement scans and innings add summary
scans. A hint during a slow operation requests just one follow-up. Settlement
waits for the standings snapshot before taking another job, bounding pending
snapshots at one in this worker. A slow snapshot can delay the next over.
Startup scans and idle delays of 3 seconds for settlement and 15 for summaries
cover missed signals, admin writes and durable retries. Those delays apply
after an empty scan or error, in addition to any ongoing work. Commentary
retains its three-second cadence, batch limit, validation and retry policy.

With two attached hubs the first hour used 2,265 direct IPC batches per hub,
avoiding 2,265 Redis acknowledgement timers and pending sets in the gateway.
The test uses identical small payloads and synchronous acknowledgements.
It measures routing and serial continuity, not socket latency, memory or
ordering under network faults. IPC serialization and hub backpressure still
cost local CPU and memory. Keep the real Redis outage and restart tests.

### Capacity limits

At one publish per ball alone, continuous viewing previously projected to
1,036,800 commands in 30 days. The new upper bound for one uninterrupted
gateway is 256 + 30 × 86,400 / 30 = 86,656 publishes. That leaves 413,344
of the supplied 500,000 commands before chat attempts, connection setup,
subscriber billing and other traffic. Even counting two extra deliveries per
publish would leave 240,032. Each restart can add 256 publishes and each
concurrent gateway has its own allowance. Verify actual metering separately.
Chat still uses the atomic Redis limit and fails closed on outages.

Unwatched matches already skip fanout and head queries. Watched matches
still share a 450 ms head check for admin commits. Continuous scoring adds
34,560 balls per awake day plus jobs, indexes and AI history. Storage remains
unbounded. No TTL, history pruning, keepalive or new public traffic was added.
The supplied 500/500 commentary baseline and empty queues were not re-probed.
Cloud RSS, Atlas growth, provider failures and end-to-end latency need separate
measurement. Revert the runtime changes and rebuild to restore prior polling
and publication rates. No data migration or queue reset is needed.
