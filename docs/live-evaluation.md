# Day 3 live evaluation · 26 December 2026

Evaluated the integrated application at [#22](https://github.com/atikshchawla/krikbuzz/pull/22) (`5aa26cb`). The local full game passed. **Public full-game sign-off remains pending.** The coordinator supplied three short live windows and a separate historical replay. Neither establishes continuous 50-client coverage for a whole public match.

## Reproduce locally

Use a clean checkout with Node 22 (tested 22.16.0), Bun 1.3.11 and no application credentials or environment files. In a separate terminal, start a disposable Redis 8 instance in an empty temporary directory. Choose an unused loopback port. Stop it with Ctrl+C after testing.

```sh
redis-server --bind 127.0.0.1 --port 58473 --save "" --appendonly no
```

Set `REDIS_TEST_PORT=58473` in the test shell (`$env:REDIS_TEST_PORT="58473"` in PowerShell or `export REDIS_TEST_PORT=58473` in sh). Leave `TEST_REDIS_URL` unset. CI uses its own Redis service on 6379.

```sh
bun install --frozen-lockfile
bun run db:generate
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:live
bun run test:integration --latency
bun run build
bun run test:contract
```

The replica runner downloads or reuses MongoDB 8.0.40, creates a temporary single-member replica, validates and seeds it, and stops it in cleanup. It supplies both database URLs. The live fixture requires a loopback test database and derives its Redis URL from the test port. It bundles the gateway test and hub together for Node. The provider transport is injected locally. No cloud credentials are required. The delayed-write test is an additional local check. CI gives the new live step two minutes.

## Full game on loopback

Windows, Redis 8.12.2, two Node hub processes, 25 persistent WebSocket clients each. The real writer ran as fast as sequential writes and snapshot reads allowed. Each innings had one wide, one wicket and 119 singles, finishing 120/1 after 20 overs. The chase targeted 121. The tie rolled into a new game with a dot and a four. The fixture checked every snapshot against the expected score and compared every received ball, in order, with MongoDB history.

| Measurement in ms | p50 | p95 | Maximum |
| --- | ---: | ---: | ---: |
| Writer return to receipt | 1.408 | 2.348 | 5.811 |
| Writer start to receipt | 25.283 | 31.572 | 41.139 |

All 12,200 live samples (244 × 50) used the same monotonic clock, so offset was zero. Percentiles use nearest rank. MongoDB commits inside the writer. Return excludes the remaining database response time, while start includes lease acquisition and the write. The one-second assertion uses the larger start-to-receipt interval. Receipt means entry to the WebSocket message callback. Browser rendering and WAN delay are outside this measurement.

- Each hub acknowledged 244 Redis batches. There were zero fallback copies, losses, duplicates or out-of-order events. The test checks full payload equality after another head poll.
- A separate viewer disconnected after sequence 1 and rejoined the other hub at 242 as writes resumed. Its 243 subsequent balls matched history. Another joined after rollover with cursor 241 and received the last ball of the tie and both new-game balls. Neither viewer contributes latency samples.
- A synthetic HTTP 429 on the first commentary request opened the circuit. The first summary job recorded an attempt without another provider call. Scoring continued. All 244 lines were missing before recovery. Advancing the worker clock 61 seconds and draining bounded batches produced 244 persisted lines and three highlights for each innings of the previous game. Four transport calls included the rejection. Deterministic choices test validation, cache reuse and recovery. They do not measure model quality, real queue drain time or sustained cloud capacity.

## Regression evidence

Lint, type generation, TypeScript and production build passed. Unit tests passed 79/79, integration 48/48 and contracts 26/27 with one optional TLS Redis probe skipped. The separate 55 ms MongoDB reply-delay test passed 12 writes across boundaries at 371–438 ms from pre-write timestamp to return, below 700 ms.

| Area | Observed locally |
| --- | --- |
| Runtime restart | Production-build contract with slow commentary and settlement measured 300 samples across 25 + 25 clients. Clock-adjusted pre-write p50/p95/max were 12/15/15 ms, offset +1 ms, RTT 8 ms. Five replayed in 3 ms. A different boot ID then served the last stored ball and next live ball matching HTTP history. |
| Hub and Redis failure | Separate fanout fixture with in-memory history repaired a gap in 14 ms and used fallback after 170 ms of paused Redis traffic. It disconnected and restored Redis, killed one hub, verified survivor continuity and replacement replay, and checked publish rejection backoff. |
| Quota and chat | Concurrent reservations competed for the final commentary allowance across generator instances. Interactive capacity and next-day recovery passed. Cross-hub approved chat, rejection 422, unavailable 503, sixth attempt 429 and rolling-window recovery passed. |
| Offline | Worker navigation fallback and latest public snapshot with update time passed. Private fields were excluded. Actual offline reload, disabled writes, install and browser reconnection remain pending. |
| Wicket push | Local encryption, fresh-event deduplication, worker notification tag, subscription persistence and ownership-checked revocation passed. Background receipt and opt-out on a physical device remain pending. |
| Voice Ask | Simulated final transcript, cancellation, permission denial, rejected start and labelled text input passed. Microphone transcription, editable review and manual submit on a supported device remain pending. |

## Public evidence supplied by the coordinator

The coordinator ran the existing 50-client probe against [the deployed match centre](https://krikbuzz-48vx.onrender.com) at `5aa26cb`. Each row covers six live deliveries after the baseline, 300 samples. The probe compares events with HTTP history and uses the lowest-RTT health sample of three to adjust the pre-write timestamp. Individual offsets and RTTs were absent from the handoff. All times below are milliseconds.

| Baseline → through | Hub split | p50 | p95 | Max | Five-ball replay |
| --- | --- | ---: | ---: | ---: | ---: |
| 8590 → 8596 | 25 + 25 | 541.5 | 773.5 | 774.5 | 389 |
| 8597 → 8603 | 26 + 24 | 532.5 | 659.5 | 659.5 | 371 |
| 8604 → 8610 | 25 + 25 | 543.5 | 662.5 | 662.5 | 360 |

All three probes passed. Separately, WebSocket replay after 8170 matched 427/427 HTTP events across two game boundaries. Game 8172–8398 ended 217/3 (120 legal balls) versus 149/10 (93). The coordinator verified all six highlights against history, including legal counts, best overs (21 in over 8 and 17 in over 13) and first wickets (overs 1 and 3).

Health, offline shell, manifest, service worker, leaderboard and chat history returned 200. The public VAPID response contained only the matching public key. Google initiation returned 303. Callback success and cancellation, hosted TLS failover, full-game live sequence counts with clock samples, complete cloud commentary coverage, cold-start timing and device checks remain open. Render Free can sleep after inactivity and pause the simulator. The warm measurements exclude wake-up.
