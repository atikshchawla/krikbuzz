# How a delivery reaches the screen

[Walkthrough](docs/evaluator-guide/README.md) · [Wire examples](docs/evaluator-guide/api.md) · [Gateway entry point](runtime/main.ts)

```mermaid
flowchart LR
  Browser -->|HTTP and WS upgrade| Gateway
  subgraph Host[One host]
    Gateway -->|HTTP| Next[Next.js App Router]
    Gateway -->|socket handoff and IPC| Hubs[Two Node hubs]
    Simulator -->|committed ball| Gateway
    Workers[Settlement and AI workers] -->|updates| Gateway
  end
  Gateway -->|publish| Redis
  Redis -->|subscribe| Hubs
  Hubs -->|WebSocket| Browser
  Next -->|chat limit| Redis
  Next --> DB[(MongoDB replica set)]
  Simulator -->|transaction| DB
  Gateway -->|head and replay| DB
  Workers --> DB
  Workers --> AI[Workers AI]
  Next --> AI
  Simulator -->|wicket after commit| Push[Web Push services]
```

1. **Render.** The [page](app/page.tsx) loads the current game and
   recent play. The browser subscribes from the snapshot sequence. The
   gateway distributes connections between two workers.
2. **Commit.** A [leased simulator](docs/t20-simulator.md) advances the
   [T20 state](lib/t20.ts). The [write transaction](lib/server/db/delivery.ts)
   stores the ball, score changes, over state and work records together.
   Only a committed delivery enters fanout. Commentary can arrive later.
3. **Deliver.** Each hub subscribes to a Redis channel scoped to this
   gateway boot. The gateway uses local IPC when Redis is missing or a
   hub fails to acknowledge a batch. See [fanout](docs/free-cloud-runtime.md#redis-fanout).
4. **Repair.** The [gateway](runtime/feed.ts) checks watched match
   heads to catch missed publishes. Each [hub](runtime/hub.ts) keeps
   128 recent balls per match and requests gaps in pages of up to 128.
   A client with more than 512 KiB queued can be disconnected before a send.
   [Reconnect](docs/live-feed.md#replay-and-fanout) starts at the last applied ball.
5. **Enrich.** Settlement updates standings. Configured workers add
   [commentary](docs/ball-commentary.md) and [innings summaries](docs/innings-summaries.md).
   [Push](docs/wicket-push.md) is best effort. A failed alert leaves the committed score intact.

## Replay and trade-offs

If the last applied ball was 42, reconnect to
`/ws?matchId=demo&since=42`. The hub registers interest before reading
the committed head. If 46 arrives while 43-45 are loading, the hub waits
for the missing range and sends the next contiguous sequence each time.
Starting at zero requests all games for that match. A commentary update
references a ball via `ballSeq` and cannot move the cursor. Refresh chat
and standings separately. See the [wire examples](docs/evaluator-guide/api.md).

- **Durability costs a transaction per attempt.** A fenced lease and a
  single writer serialize scoring for a match. This limits write throughput
  but lets the snapshot, history and pending work recover together.
- **Redis speeds up distribution.** MongoDB remains the replay source
  because Pub/Sub can miss messages. Head checks add reads and repair
  delay. IPC handles a Redis outage on this host. Losing the host still
  disconnects both hubs.
- **Bounded queues protect other viewers.** Slow clients may need another
  connection and a history read. Simultaneous reconnects shift load to storage.

## Grounded AI

Cloudflare Workers AI selects from constrained inputs. The server owns
the score and verifies each selection.

- [Commentary](docs/ball-commentary.md) uses validated phrase choices
  cached by outcome. Reuse saves quota at the cost of variety. A job can
  wait for a usable choice while the next ball proceeds.
- [Summaries](docs/innings-summaries.md) freeze the innings at its final
  sequence. The model selects three distinct fact IDs. The server rejects
  invalid IDs and renders the corresponding evidence.
- [Ask](docs/ask.md) reads a committed scorecard before classification.
  Exact suggestions bypass the model. For other supported questions the
  classifier selects a statistic and scope. Server code computes the answer
  and cites `sourceSeq`. Unsupported requests such as forecasts get a refusal.
- [Chat](docs/fan-chat.md) requires moderation before publication. Provider
  failure can block a post while spectators continue receiving balls.

## Data model

Selected logical associations from the [Prisma schema](prisma/schema.prisma).
Most connections use stored IDs or compound keys in application code.
The diagram omits operational collections and embedded score fields.

```mermaid
erDiagram
  Match ||--o{ Game : matchId
  Game ||--o{ Over : gameId
  Over ||--o{ Ball : contains
  Ball ||--o| Commentary : ballId
  Game ||--o{ Summary : gameId
  Over ||--o{ Prediction : receives
  User ||--o{ Prediction : userId
  Game ||--o{ Standing : gameId
  User ||--o{ Standing : userId
  User ||--o{ Session : userId
  User ||--o{ Identity : userId
  User ||--o{ ChatMessage : authorId
  Match ||--o{ ChatMessage : matchId
  Match ||--o{ PushSubscription : matchId
  PushSubscription ||--o{ PushDelivery : subscriptionId
```

- `Match.currentGameId` changes on rollover. The unique ball key
  `(matchId, seq)` continues across games, including illegal deliveries.
- `(gameId, innings, over)` identifies an over. Adding `userId` makes a
  pick unique. Standings use `(gameId, userId)`, so a new game starts fresh.
- Jobs are unique by `(kind, sourceId)`. One ball can have one commentary
  record and one innings can have one summary. A push claim is unique by
  `(subscriptionId, matchId, seq)`.

## What 100,000 simultaneous viewers would require

**Capacity is unproven.** Both hubs share a host and a gateway. A second
gateway would use a different Redis channel. The [50-client probe](docs/live-feed.md#delivery-probe)
exercises a much smaller workload.

For one hot match, assume a 1,000-byte frame every three seconds.
100,000 copies cost about 33 MB/s (267 Mb/s) of outbound payload before
TLS, framing, chat, standings or replay. Evenly spread across today's
two hubs that would mean 50,000 sockets each. Neither figure is a measurement.

| Pressure point | Proposed change and validation |
| --- | --- |
| Shared host and boot-local channel | Spread hubs across hosts behind WebSocket-aware balancing. Route committed events by match across gateways. Keep one fenced writer per match. Kill a host and check continuity. |
| Hot match and slow clients | Replicate the hot topic to multiple hubs, serialize each frame once per hub and bound queues. Measure file descriptors, memory, event-loop delay, egress and disconnects. |
| Reconnect surge | Cache immutable ranges across hosts, bound HTTP history with pagination and stagger reconnects. Compare replay to stored sequences during a mass reconnect. |
| Expensive updates | Measure full standings payloads, chat traffic and queue age. Consider ranked pages and deltas with snapshot recovery. Keep model work off the scoring path. |

Before claiming capacity, ramp distributed clients through a full game and
rollover. Report sustained connections, p50/p95/p99 delivery delay, gaps,
duplicates and catch-up time under steady load and failure. Include resource
and cost measurements for the same run.
