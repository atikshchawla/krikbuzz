# Krikbuzz Live

[Day 5 results](docs/evaluator-guide/results.md) · [Release checks](docs/evaluator-guide/release-checks.md)

[Open the demo](https://krikbuzz-48vx.onrender.com) · [Evaluator walkthrough](docs/evaluator-guide/README.md) · [API examples](docs/evaluator-guide/api.md) · [Architecture](ARCHITECTURE.md)

**Demo caveat.** The [free service](docs/free-cloud-runtime.md) can sleep
after 15 minutes without traffic. Play pauses during sleep and waking can
take about a minute.

Follow a simulated T20 match ball by ball. Guests can inspect both innings,
read chat and follow the standings. Sign in to predict an over, post a
message or ask a scorecard question. The Next.js App Router, React,
TypeScript and Tailwind frontend shares one origin with two WebSocket hubs.

![Desktop match centre during a simulated chase](docs/match-centre/1440.png)

[Mobile fixture](docs/match-centre/390.png) · [Screenshot context](docs/match-centre/README.md) · [Original delivery plan](PLAN.md)

[Three-minute walkthrough](docs/evaluator-guide/results.md#three-minute-walkthrough) |
[Mobile checklist](docs/evaluator-guide/README.md#mobile-checklist) |
[Test logins](#test-logins) | [AI usage log](#ai-usage-log)

**[Public spot check](docs/evaluator-guide/results.md#public-spot-check) on 27 December 2026.**
At `c32f7f6`, 50 viewers received six balls each with a clock-adjusted
p95 of 538.5 ms. Five-ball replay took 477 ms. Availability and latency
can change with host sleep, network conditions and free-tier quotas.

## Feature status

These features are implemented. The [evaluation results](docs/evaluator-guide/results.md)
distinguish local fixtures, public observations and outstanding checks.

| Area | What to try | Limits |
| --- | --- | --- |
| M1 Auth and roles | [Email signup](docs/email-auth.md), fan and admin access, [Google login](docs/google-login.md) | Google needs OAuth settings. Real consent and callback remain unverified. |
| M2 Match simulation | [T20 loop](docs/t20-simulator.md), extras, chase and rollover | Synthetic play pauses during sleep. |
| M3 Live updates | [WebSocket feed and replay](docs/live-feed.md) | Two hubs share a host. |
| M4 Predictions | [Lock an over](docs/over-predictions.md) and check [standings](docs/leaderboard.md) | One pick per fan per open over. Ranks reset each game. |
| M5 Chat | [Moderated chat](docs/fan-chat.md), replies and reactions | Posting needs sign-in, Redis and moderation. |
| M6 AI commentary | [Ball descriptions](docs/ball-commentary.md) | Quota exhaustion can delay new lines. |
| M7 Ask | [Scorecard questions](docs/ask.md) with source sequence | Limited English statistics, no forecasts. |
| G1 Fanout | [Redis and two hubs](docs/free-cloud-runtime.md#redis-fanout) | Local IPC fallback can mask Redis failure. |
| G2 Summaries | [Three highlights per innings](docs/innings-summaries.md) | Requires a completed innings and available AI worker. |
| Bonus | [Offline card](docs/offline-scorecard.md), [wicket push](docs/wicket-push.md), [voice Ask](docs/ask.md#voice-questions) | Chrome offline recovery checked. Physical phone installation, background delivery, opt-out and real transcription still need verification. |

## Start without credentials

Use Node.js 22 and Bun 1.3.11. Bun manages packages and runs tests. Node runs
Next.js. No account, database or provider credentials are needed to get started.

```sh
bun install --frozen-lockfile
bun run db:generate
bun run dev
```

Plain Next.js serves HTTP. Without a database the home page shows a retry
option. For automated coverage with a disposable replica, go to
[verification](#verification). For interactive play, stop the dev server
and continue below.

Open [the app](http://localhost:3000) or [the health endpoint](http://localhost:3000/api/health).
Health returns HTTP 200 with exactly `{"status":"ok"}` and `Cache-Control: no-store`.
It checks whether the web process can respond. It does not contact MongoDB,
Redis or any cloud provider.

## Run the live match

After installation and client generation, copy [.env.example](.env.example)
to an ignored local file (PowerShell example below). Set `DATABASE_URL` to an **empty disposable MongoDB replica-set database** with a database
name. Transactions require a replica set. Use [storage setup](docs/storage.md)
for details. For test logins also set `SESSION_SECRET` to at least 32 random
characters. Leave unused [integrations](#configuration) blank.

```powershell
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

After editing the file, load its simple unquoted values into the same
PowerShell session for Prisma, Bun and the Node gateway. Check the database
target before pushing the schema or seeding.

```powershell
Get-Content -LiteralPath .env.local | ForEach-Object {
  if ($_ -match '^([A-Z_]+)=(.*)$') {
    [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], 'Process')
  }
}
```

```sh
bun run prisma db push --skip-generate
bun run db:seed
bun run build
bun build runtime/main.ts runtime/hub.ts --target=node --packages=external --outdir=build --entry-naming='[name].mjs'
node build/main.mjs
```

Open [the match](http://localhost:3000) and watch for a new delivery.
The gateway runs the simulator and both hubs. Local IPC keeps the feed
working without Redis. In another terminal, run
`bun run probe http://127.0.0.1:3000` to compare [socket delivery and HTTP history](docs/live-feed.md#delivery-probe).

## Test logins

- **Guest** opens the match directly. No credentials are needed.
- **Fan** opens `/login`, creates a disposable account with a unique email
  and private password, then signs in with those details. No shared
  passwords are published.
- **Local admin** first confirm that `DATABASE_URL` points to your disposable
  local replica set. Follow [admin provisioning](docs/email-auth.md#provisioning-an-admin)
  to pipe private JSON with a fresh email, name and password to
  `bun scripts/provision-admin.ts` via stdin. Keep it outside the checkout
  and shell history. The script only creates accounts. Sign in normally
  and open [the local dashboard](http://localhost:3000/admin).

## AI usage log

| Stage | Assistance and boundaries |
| --- | --- |
| Planning | Codex agents helped break down the [delivery plan](PLAN.md), dependencies and acceptance checks. |
| Implementation | Codex agents helped write and revise application code, including the match UI, server routes and realtime workers. |
| Tests | Codex agents helped write fixtures, automated checks and delivery probes. Simulated provider responses cannot verify live integrations. |
| Documentation | Codex assisted with setup instructions, architecture diagrams, walkthroughs and summarizing recorded measurements. |
| Runtime | Cloudflare Workers AI supports commentary selection, summary selection, chat moderation and question classification. [Grounding rules](ARCHITECTURE.md#grounded-ai) keep scoring and answer calculations in application code. |

## Verification

From a clean checkout after the frozen install, leave application secrets
unset. Run these checks in order.

```sh
bun run db:generate
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run build
bun run test:contract
```

- Type checking generates Next.js route definitions and checks the public API
  and event shapes in [tests/types](tests/types/contracts.ts).
- Unit tests use Bun's test runner and isolated inputs.
- [Storage integration tests](docs/storage.md) start a disposable MongoDB
  replica set. The first run downloads the server binary.
- Contract tests need a fresh build. They launch and stop Node production
  servers on ephemeral loopback ports. Run `bun run start` separately only
  for manual production testing.

## Configuration

Leave unused settings blank. Copy the names from [.env.example](.env.example)
into ignored `.env.local` or the host's secret store. Set `PORT` in the shell
or host before launch. The default is 3000. Keep credentials server-side and
out of Git. Replace any previously shared database credentials before use.

[Server configuration](lib/server/config.ts) is validated when Next.js loads its
configuration. Malformed values fail startup with the setting name. Checks
cover format and presence only. Integrations will require their own settings
when enabled by the corresponding feature.

| Settings | Expected values when supplied |
| --- | --- |
| `DATABASE_URL` | MongoDB or MongoDB SRV URL with a database name |
| `REDIS_URL` | `rediss://` for fanout and [chat limits](docs/fan-chat.md). Local tests also accept `redis://127.0.0.1:<port>`. |
| `SESSION_SECRET` | At least 32 random characters for [sign-in](docs/email-auth.md) and protected actions |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | All three [Google sign-in settings](docs/google-login.md) together |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Both [Workers AI settings](docs/ball-commentary.md) for commentary, summaries, moderation and [Ask classification](docs/ask.md) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Both [wicket alert keys](docs/wicket-push.md) together |
| `RENDER_EXTERNAL_URL` | Public HTTPS origin used as the Web Push subject |

## Shared contracts

Use type-only imports from [lib/contracts.ts](lib/contracts.ts) in servers and
clients. Validate untrusted input at each route. The types describe parsed
values and public JSON. Innings and over numbers start at one. A replay
cursor of zero includes all deliveries. Only a `ball` event advances the
per-match cursor, including across games. Keep commentary references in
`ballSeq` and refresh auxiliary data independently on reconnect.