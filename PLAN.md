# Krikbuzz Live — five-day delivery plan

**Target:** Ship the complete T20 match centre by the end of Day 3. Day 4 is the last day for unfinished features. Reserve Day 5 for fixes, polish, measured results and the walkthrough. Start extra work only when all listed features pass.

**Scope:** M1–M7, Google sign-in, two WebSocket hubs with Redis, three-highlight innings summaries, wicket push, offline scorecard and voice questions. Everything evaluators need runs in the cloud on free plans. This document describes planned work. No live performance results have been collected yet.

## What evaluators will see

Open the public link directly on match `demo`. A sticky score shows teams, runs, wickets, overs, run rate, target and connection status. The newest ball appears immediately. Commentary arrives separately. Mobile tabs expose the feed, scorecard, predictions, leaderboard, chat and Ask. On wider screens keep the score and feed visible alongside the selected panel.

Guests can follow play, read chat and see rankings. Prompt for login at prediction, chat submission or Ask, then restore the selected panel. Offer email/password and show Google only when configured. Never submit a stale prediction automatically after login.

**Free hosting limitation:** [Render Free](https://render.com/docs/free) can sleep after 15 minutes without incoming traffic and take about a minute to wake. The simulator pauses while asleep. The 3-second delivery target applies while running. This leaves a known gap against the literal always-live requirement. Disclose it beside the demo link. Measure cold start separately from live latency. Plan for sleep and restart without synthetic keep-alive traffic or dependence on a developer laptop. Redis pings do not wake the web service.

## Delivery sequence

Each branch below gets a fresh T3 thread and a separate PR. Work from merged dependencies. Independent features can proceed concurrently once shared contracts land. Include UI, tests and documentation with each feature. Assign shared route, schema and navigation changes to one branch at a time.

### Day 1 — get a real ball onto a public phone

| Branch | Depends on | Deliverable |
| --- | --- | --- |
| `chore/project-foundation` | Existing Next.js starter | Shared request/event types, config validation, lint, typecheck, unit and contract test harness, CI, health endpoint |
| `ops/free-cloud-runtime` | Foundation | Public HTTPS and WSS upgrade probe, sleeping-host restart test, Redis connectivity, provider quota and memory measurements |
| `feat/match-storage` | Foundation | Pinned Prisma schema, Atlas transaction smoke test, indexes, seed teams and resumable demo state |
| `feat/email-auth` | Storage | Signup, login, session handling, fan/admin enforcement, login UI and controlled admin provisioning |
| `feat/t20-simulator` | Storage | Tested scoring reducer, automatic loop, snapshots, matches and ball history. Add admin simulate route after auth merges |
| `feat/live-feed` | Simulator and runtime | Native WebSocket hub, ordered replay, reconnecting client, basic score and feed on the public link |

**Exit check:** A fan can log in and watch a stored ball. Disconnect for five deliveries and recover exactly those deliveries before the next live one. Restart without resetting the score or cursor. Verify fan access to simulate is denied. Run an initial 50-client test today. Resolve infrastructure failures before building on them.

### Day 2 — complete the mandatory product

| Branch | Depends on | Deliverable |
| --- | --- | --- |
| `feat/mobile-scorecard` | Live feed | Full batter and bowler tables, chase, tabs, desktop layout, connection states and accessible navigation |
| `feat/google-login` | Email auth | OAuth callback, identity handling, conditional button and mocked provider tests |
| `feat/over-predictions` | Auth and live feed | Upcoming over, bucket selection, lock state, atomic submission and idempotent scoring |
| `feat/live-leaderboard` | Predictions | Current game ranks, personal points, standings updates and game reset |
| `feat/ball-commentary` | Simulator and cloud probe | Shared cloud model adapter, durable jobs, validated English lines, asynchronous feed updates |
| `feat/fan-chat` | Auth, hub and model adapter | Chat history, realtime delivery, shared sliding limit and moderation |
| `feat/ask-match` | Auth, score data and model adapter | Grounded question answering, refusal cases, source sequence and mobile panel |

**Exit check:** Run the full M1–M7 contract suite against the integrated build. Two users see the same ball, message and leaderboard change. A slow model cannot delay a delivery. Record any outstanding external credentials separately from passing tests.

### Day 3 — finish good-to-haves and all bonuses

| Branch | Depends on | Deliverable |
| --- | --- | --- |
| `feat/redis-fanout` | Runtime and hub | Two independently running hub instances, Redis pub/sub, gap repair, cross-hub tests and restart recovery |
| `feat/innings-summary` | Commentary and score data | Exactly three verified highlights for each completed innings |
| `feat/offline-scorecard` | Mobile scorecard | Installable PWA, service worker, offline snapshot and reconnect catch-up |
| `feat/wicket-push` | Service worker and simulator | Opt-in Web Push, unsubscribe, background delivery and duplicate protection |
| `feat/voice-ask` | Ask | Browser speech recognition, editable transcript, permission handling and text fallback |
| `test/live-evaluation` | Integrated features | Reproducible 50-client latency, replay, restart, quota exhaustion and end-to-end regression reports |

**Exit check:** Exercise every feature on the public origin. Run through a complete T20 loop, including the innings transition and the next game. Capture live evidence for both hubs and each bonus. Mark unavailable integrations as pending until exercised.

### Day 4 — close gaps and improve

1. Finish any spillover by end of day. Fix missing balls, unauthorized writes, scoring races, moderation leaks and invented statistics first.
2. Repeat load tests during chat bursts, simulated provider failure and hub restarts. Inspect memory, database latency, queue age and Redis disconnects. Tune based on measurements.
3. Test Google with real credentials when supplied. Check push on a compatible phone, PWA offline reload and voice permission denial. Audit keyboard order, contrast, screen readers and narrow screens.
4. When all gates pass, consider optional improvements such as shareable scorecards or richer match filters. Keep each in a separate branch.

### Day 5 — release rehearsal

Freeze feature scope. Fix remaining regressions, rerun CI from a clean checkout and repeat the public evaluation. Use `docs/evaluator-guide` for setup, environment variable names, architecture, demo link, sleep caveat, test commands, results, limitations and walkthrough. Check that the last known good build can be restored without erasing match data.

Only on Day 5, consider ping software if it complies with the hosting provider's terms and free quotas. Keep the sleep caveat and restart tests regardless of that decision.

## Architecture and free service choices

| Component | Implementation and Day 1 verification |
| --- | --- |
| Web and API | Keep Next.js 16.5.3 App Router, TypeScript, React, Tailwind and Bun 1.3.11 for package management. Use Node runtime Route Handlers under `app/api`. Read the installed Next.js guides before coding. Keep live reads request-dependent and uncached with Cache Components enabled. |
| Public origin | Proposed Render Free web service. A lightweight gateway listens on the assigned port, forwards HTTP to `next start` and balances native `/ws` upgrades across two internal Node hub processes. Keep a single simulator owner and a bounded asynchronous job runner. Verify process memory and free hours before committing to this topology. |
| Hub scaling | Two hub processes on one free host demonstrate Redis fan-out and independent reconnects. They share a machine failure domain. Verify separate process IDs and clients on each. If memory is insufficient, test separate free cloud services within available quotas and disclose any unproven two-instance behavior. |
| Storage | MongoDB Atlas with a named application database. Pin `prisma` and `@prisma/client` to 6.19.3 per the agreed [MongoDB connector choice](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mongodb). Validate, generate and use reviewed `prisma db push` changes on a test database first. Keep explicit backfill scripts and verify indexes and replica-set transactions. |
| Redis | Test a free Redis-compatible service with persistent TLS pub/sub connections and atomic sliding-window operations. Measure commands and bandwidth with two subscribers. MongoDB remains the replay source after Redis loss. |
| Cloud AI | Start with [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/) on Workers Free, currently 10,000 neurons/day. [Hugging Face Inference Providers](https://huggingface.co/docs/inference-providers/pricing) lists no included credits for free accounts. Keep it optional only if usable at zero cost. No paid overages or locally hosted inference. |

**Capacity gate:** At 2.5 seconds per delivery, continuous operation produces 34,560 balls/day. Measure model usage per representative batch, cache hit rate, moderation and Ask demand, daily database growth including indexes, and Redis traffic. Compare projected usage with actual free quotas. Keep headroom for interactive requests. Report insufficient capacity immediately. Never silently drop ball history or charge for overflow.

**Secrets:** Rotate the Atlas credential shared during planning before using it. Supply the replacement only through ignored local environment files and cloud secrets. Use a least-privilege database account and separate test database. Document placeholders for database, Redis, session, Google, AI and VAPID configuration. Keep tokens, OAuth secrets and private keys out of browser bundles, logs, branch prompts, PRs and screenshots.

## Data model and invariants

| Collection | Key fields and constraints |
| --- | --- |
| User, Identity, Session | Unique normalized email, name, optional password hash, role defaulting to fan. Unique provider and subject pair. Unique hashed token, user, expiration and revocation. |
| Match, Game | Stable public match ID `demo`, current game ID, last sequence, version and simulator lease. Game stores teams, playing XIs, innings, score snapshot, target, result and timestamps. |
| Ball | Unique `(matchId, seq)`. Game, innings, over, attempted delivery, legal count, striker, non-striker, bowler, bat runs, extras by type, wicket details, timestamp and score after delivery. Index game and innings for stats. |
| Over, Prediction | Unique over per game and innings. State, runs and settlement marker. Unique `(gameId, innings, over, userId)` for predictions, with bucket, submission time and awarded points. |
| Standing, ChatMessage | Unique game/user standing indexed by points. Chat stores match, author, approved text and time with ordered history index. |
| Job, Commentary, Summary | Unique job kind and source ID, lease, retry time and attempts. One validated commentary per ball and one summary per game/innings. Store evidence references and model provenance. |
| PushSubscription, PushDelivery | Unique endpoint, keys and subscription preferences. Deduplicate dispatch per subscription and wicket sequence. Remove expired endpoints. |

### T20 simulation and scoring

- Use fictional teams. Each innings ends at 120 legal balls, ten wickets or a successful chase. The chase target is first-innings runs plus one. Record a tie on equal completed scores. Start the next game on the next tick without resetting the match sequence.
- Schedule a delivery every 2.5 seconds while awake. Keep intervals at or below 3 seconds across transitions. On wake, resume persisted state without fabricating deliveries during sleep. Auto-start `demo` independently of the admin endpoint.
- Apply one pure reducer to simulator fixtures, persisted events and score verification. Wides and no-balls add runs without advancing legal count. Track batter runs separately from extras, rotate strike, handle dismissals and change ends. Display overs as completed overs plus remaining balls, e.g. `3.5` for 23 legal balls. Run rate is `6 × runs / legalBalls`, displayed as zero before the first legal ball.
- Use a renewable owner lease with a fencing version. In one transaction verify ownership and expected state, allocate the next integer sequence, insert the ball, update the snapshot and over, and enqueue durable work. Publish only committed events. Retry conflicts safely. An admin trigger uses the same writer and cannot start a second loop.

### Replay and live delivery

1. A new viewer loads a consistent score snapshot and its sequence. A returning viewer uses the last contiguous sequence actually applied. Explicit `since=0` requests all balls.
2. Subscribe to the match and buffer new events **before** reading the committed high-water sequence H.
3. Read indexed balls where `since < seq <= H` in ascending order, using internal batches. Flush buffered events above H in order, discard duplicates and switch to live delivery without a gap.
4. Repair holes from MongoDB before advancing the cursor. Periodically compare hub cursors to persisted state to recover a lost final publish. Bound slow-client buffers and reconnect from the last applied sequence on overflow.
5. Client reconnects with backoff and jitter. Only ball messages advance its cursor. Refresh chat, standings, summaries and delayed commentary separately on reconnect. Never add a replayed ball twice to a snapshot.

### Predictions and standings

Use one-based innings and over numbers. Advertise the next eligible over during the current over, including upcoming innings and game transitions. The first attempted delivery locks an over, including a wide or no-ball. Serialize submission and locking through a conditional write on the same over record inside the transaction. Reject stale targets and duplicate picks.

Score total over runs including extras. Award **10** for the exact bucket, **3** for either adjacent bucket and **0** otherwise. Settle a started partial over at innings end and void unstarted ones. Apply each award once even after retries, then broadcast standings. Rank by points descending with deterministic ties. A new game starts fresh standings while retaining prior results.

## Contract to protect in CI

Use `Authorization: Bearer <token>` for protected calls. In the table, `:id` includes the public ID `demo`. Preserve the required fields even when adding metadata.

| Request | Access and expected behavior |
| --- | --- |
| `GET /api/health` | Public. Return exactly `{"status":"ok"}`. |
| `POST /api/auth/signup` | Public. Accept `{email,password,name}`. Return `{token,user}`. Ignore or reject role injection. |
| `POST /api/auth/login` | Public. Accept `{email,password}`. Return `{token,user}` without sensitive fields. |
| `GET /api/matches` | Public. Include `demo`, current snapshot, sequence and eligible prediction target. |
| `GET /api/matches/:id/balls?since=<seq>` | Public. Return `{"balls":[...]}` containing every later delivery in ascending order. |
| `/ws?matchId=<id>&since=<seq>` | Public native WebSocket. Each delivery has `"type":"ball"` and increasing integer `seq`. Distinct types for all auxiliary events. |
| `POST /api/matches/:id/predictions` | Signed in. Accept `{innings,over,bucket}` with `0-5`, `6-10` or `11+`. Return 409 for locked or duplicate picks. |
| `GET /api/matches/:id/leaderboard` | Public. Current game standings consistent with live points. |
| `POST /api/matches/:id/chat` | Signed in. Accept `{text}`. Return 422 for abuse and 429 for rate limits. |
| `POST /api/matches/:id/ask` | Signed in. Accept `{question}`. Return `{"answer":"..."}` including explicit refusals. |
| `POST /api/matches/:id/simulate` | Admin only. Return 401 without valid authentication and 403 for a fan. |

Add Google start/callback, public chat history, snapshot and push subscription routes without changing the evaluator contract. Hash passwords with Argon2id, issue expiring revocable sessions, validate roles server-side and provision admins through a controlled script. Use secure HTTP-only cookies for browser sessions with origin checks on writes. Verify Google state, nonce, PKCE and identity. Require authenticated confirmation before linking an existing email account.

## AI and moderation

- **Commentary:** Queue one job per committed ball. Generate short English lines from that delivery alone. Batch independent inputs with IDs, validate each result against permitted facts and reject extra names, numbers or unsupported claims. Reuse model-written lines only for equivalent facts. Publish by sequence and persist for replay. A factual placeholder during retries does not count as completed AI commentary. Track missing lines and oldest job age.
- **Ask:** The model selects an allowlisted intent and parameters. Validate them, query stored deliveries up to a fixed sequence and render the answer from typed results. Handle ties, innings boundaries, extras and missing data. For “who is the top scorer?” sum bat runs by batter for this game and return every tied leader. Refuse unsupported questions, future claims and requests to bypass the data. Never execute model-generated queries or accept model-supplied statistics.
- **Chat:** Enforce five attempts per authenticated user per rolling ten seconds across both hubs using atomic Redis operations. Normalize and bound text, screen obvious abuse and run AI moderation before storage or broadcast. Reject abusive messages with 422. If moderation is unavailable, return a retryable 503 and publish nothing. Render plain text only.
- **Summaries:** At innings end compute candidates from stored events, including score, wickets and best scoring over. Ask the model to select and phrase exactly three highlights. Verify each against evidence and retry invalid output. Handle short innings using score, legal deliveries and result.
- **Free quota exhaustion:** Use timeouts, capped retries with backoff, a circuit breaker and usage counters. Keep scoring and live fan-out independent. Queue deferred commentary and summaries, show explicit AI availability, and handle supported deterministic Ask queries from stored facts. Document degraded behavior and verify eventual recovery before claiming full AI coverage.

## Acceptance evidence

| Area | Evidence required before sign-off |
| --- | --- |
| Auth and roles · 10 | Signup, login, invalid and expired token, duplicate email, role injection, admin success, fan denial, Google callback success and cancellation |
| Feed · 12 | Deterministic fixtures for extras, strike, wickets, chase, tie, partial over, restart and loop. Recompute score from history and compare every snapshot |
| Realtime · 20 | Connect 50 clients across both hubs on the public URL for a full game. Compare each client's sequence list to stored history. Measure commit-to-receipt with clock offset recorded. Report p50, p95, maximum, lost, duplicate and out-of-order counts. Every connected client must receive every live ball within 1 second. Test replay separately during ongoing writes and across a game reset |
| Predictions · 15 | Race two submissions and the first delivery, test all nine bucket combinations, boundaries 5/6 and 10/11, partial settlement, retry and reset |
| Chat · 10 | Cross-hub delivery, sixth message blocked, sliding-window recovery, abuse 422, unavailable provider and no rejected text in history |
| AI · 18 | Real cloud smoke test plus deterministic provider fixtures. Compare completed commentary count to balls, verify exact three-highlight summaries, tied scorers, unsupported questions, malicious prompts and delayed responses |
| Engineering · 15 | Clean build, lint, typecheck, unit, integration, HTTP and WebSocket contract tests, mobile and desktop screenshots, keyboard and screen-reader checks, loading, empty, reconnect and error states |
| Bonuses · up to 30 | Demonstrate background wicket push once per event with opt-out, offline reload with last-updated time and disabled writes, reconnect recovery, voice transcription and usable text fallback |

Cache only the public shell and latest public scorecard for offline use. Avoid caching tokens, authenticated responses or private questions. Announce connection changes and key events politely without moving focus or reading the entire feed on every ball.

## Branch, thread and PR policy

Use the [qoomon Conventional Commits guide](https://gist.github.com/qoomon/5dfcdf8eec66a051ecd85625518cfd13) for commit subjects and PR titles. The project extends its types to branches with `<type>/<short-kebab-description>`. Example branch `feat/live-feed`, example title `feat(realtime): replay missed balls before live delivery`.

1. Start a new T3 thread with an isolated worktree from updated `origin/main` for each branch. Give it the feature, dependencies, owned files, required checks and acceptance criteria. Keep credentials out of thread prompts.
2. Make small conventional commits. Use a fresh `fix/...`, `perf/...`, `test/...` or `docs/...` thread for independent follow-up work. Maintain a tracker linking each thread, branch, PR and merge commit.
3. Open a detailed PR into `main`. Quote the relevant requirement with a Markdown blockquote. Explain user impact, design, API and schema changes, alternatives considered, environment names, reproducible test steps, actual results, screenshots or latency evidence, known limitations and rollback. Link dependencies.
4. Update against main and rerun required checks. Squash-merge only after green checks and resolved blockers. Verify the merged build and public smoke test before dependent work proceeds.

## Walkthrough rehearsal

- **How does reconnect work?** Disconnect a viewer, show the last applied cursor, reconnect to the other hub and compare the replay with the HTTP history. Explain the buffer and high-water boundary.
- **How do we prevent invented stats?** Trace a top-scorer question from model intent to a stored-data aggregation and deterministic answer. Follow with a question about an unrecorded match and show the refusal.
- **What breaks first at 100,000 fans?** Measure socket memory, file descriptors, event-loop lag and outbound bandwidth before extrapolating. At 2.5 seconds per ball, 100,000 viewers require about 40,000 ball deliveries per second on average, with a burst of 100,000 each tick. Discuss per-hub broadcast, bounded queues, more hosts, reconnect storms, shared replay caches and separate AI workers. Distinguish these estimates from the measured 50-client result.
