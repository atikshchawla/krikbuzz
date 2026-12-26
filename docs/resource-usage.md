# Day 4 resource measurements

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

## Capacity limits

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
