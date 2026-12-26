# Delayed ball commentary

The [gateway](free-cloud-runtime.md) runs the simulator and one commentary
worker. A delivery already creates a unique `commentary` job in the ball
transaction. Scoring and ball fan-out never await inference. A viewer sees
the factual outcome immediately. Only completed lines carry an AI label.

## Activation and rollback

Use a dedicated **Workers Free** account. Supply both server-only variables
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` to the gateway and restart.
Follow the [Workers AI REST setup](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
for a scoped token. Leave both unset for local use or to stop inference.
With no credentials the worker stays off, jobs accumulate, the UI reports
unavailability and previously saved lines remain readable. Starting the
configured gateway resumes the queue without a backfill command.

Run `bun run db:generate` and verify `bun run test:integration` on the
disposable replica before applying a reviewed Prisma schema push to a test
database. The only additions are `AiUsage` (UTC date and purpose) and
`CommentaryTemplate` (model and outcome), both using MongoDB's unique
`_id` index. Check the existing `Job(kind, completedAt, retryAt)` and unique
`Job(kind, sourceId)`, `Ball(matchId, seq)` and `Commentary(ballId)` indexes.
No existing records need changes. For rollback disable credentials or restore
the previous gateway and Next build. Retain both collections, job history
and the daily reservations.

## Cost controls

The server module `@/lib/server/ai` exposes
`generateText({ purpose, system, prompt, maxTokens }): Promise<string>`.
Use 1–512 output tokens and at most 8,192 combined UTF-8 input bytes.
Callers validate returned text and handle failures. The adapter pins
[Granite 4.0 H Micro](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/)
and uses a five-second timeout. Granite choices require a completed assistant
message with a stop reason and no refusal. Legacy `result.response` is
accepted only when choices are absent. A 429 or three consecutive failures pause
calls in that process for a minute. No provider retries or paid fallback.

[Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
lists 10,000 free neurons per UTC day. The gateway and Next child share
atomic reservations in MongoDB. Daily limits are 1,200 for commentary,
1,800 for summaries, 2,500 for chat and 2,500 for Ask. This leaves 2,000
unallocated. Keep Workers Free as the hard billing boundary. The adapter
cannot inspect account plans, other applications' usage or future pricing.

Each request reserves `ceil((bytes + 512) × 0.0016 + maxTokens × 0.011)`
before sending. Rounding up and counting each byte as a token provides a
conservative estimate. Failed calls keep their reservation. A local dry run
of the prompt for one dot ball measured 338 bytes and 40 output tokens
allowed (2 reserved neurons). A batch of all 12 simulator outcomes measured
1,598 bytes and 480 allowed tokens (9 reserved). These are estimates. Measure
real usage and output acceptance with a dedicated account before claiming
coverage. At 34,560 deliveries per day even two reserved neurons per ball
would exceed the allocation.

## Queue and replay

- Every three seconds, when idle, lease up to 12 due jobs for 30 seconds.
  A full queue uses eight recent and four oldest due jobs. One request can
  handle all uncached outcomes in a batch. A failed outcome cools down for
  one minute across batches. Jobs retry after one, two and four minutes,
  then hourly. Quota resets at midnight UTC. Recovery waits for the next
  eligible retry.
- For each distinct outcome the model selects three different 1-based
  positions (all if fewer) from complete English alternatives. Each row
  must have exactly an ID and its picks. Reject repeated IDs, duplicate,
  fractional or out-of-range picks and wrong counts. The previous single
  text response is accepted only after trimming and exact matching.
  Store only listed lines of at most 100 characters. No player, score,
  over, shot, field placement or game context is inferred.
- Cache the selected strings as a JSON array under the existing model,
  bat runs, four extra counts and dismissal kind key prefixed with
  `variants/v1/`. Older workers ignore those keys on rollback. Revalidate
  every cached line against the current outcome. When upgrading an old
  entry, keep its exact valid text available during failures and cooldown.
  Without a valid choice the job stays pending. Existing ball lines never
  change. New balls cycle through the pool by sequence number, so outcomes
  three deliveries apart can still repeat.
- Store each line with its ball ID and model, update the template and
  complete the job in one lease-checked transaction. Publish only after
  commit. The enabled worker logs aggregate missing count, approximate
  oldest job age in seconds, completed lines and distinct inputs at first
  pass and every five minutes. Inspect `AiUsage.requests` and
  `AiUsage.reserved` for daily reservations.
- `GET /api/matches/:id/commentary` returns uncached `{ enabled, lines }`
  for up to 36 latest balls in sequence order. The feed fetches on mount
  and socket open. It merges by `ballSeq` even if a line arrives before its
  ball. It reports a delay if the latest five deliveries lack lines.

## Shared live events

After committing approved public data, call `publishAuxiliary(event)` from
`@/lib/server/auxiliary`. Use the existing `LiveEvent` shapes for commentary,
chat, leaderboard or summary. Next sends these through private IPC to the
gateway. Gateway jobs publish directly. Both hubs filter by match and keep
auxiliary messages outside ball replay and cursor tracking. This is
single-host delivery. Redis fan-out is separate work.

Client panels use `useAuxiliary(matchId, type, onEvent, onOpen)` from
`@/app/use-auxiliary`. Load history on panel mount and refresh it in
`onOpen` to repair any lost publish. Only the shared live feed opens a socket.

## Verification

Use Bun 1.3.11 and Node 22 with no external service variables set.
Run `bun run test:unit`, `bun run test:integration`, `bun run build` and
`bun run test:contract`. The tests use synthetic provider responses and
temporary loopback MongoDB replicas. They exercise malformed outputs, daily
limits, lease takeover, cache reuse, slow inference, recovery and two hubs.
A disposable replay of 24 alternating dots and singles produced three
distinct lines per outcome, four uses each, with one synthetic inference
across two batches. This measures rotation under controlled selections.
Production wording distribution, public-host timing and full-day capacity
remain unverified.
