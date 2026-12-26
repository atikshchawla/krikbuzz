# Krikbuzz Live

[Day 5 results](docs/evaluator-guide/results.md) · [Release checks](docs/evaluator-guide/release-checks.md)

[Open the demo](https://krikbuzz-48vx.onrender.com) · [Evaluator walkthrough](docs/evaluator-guide/README.md) · [API examples](docs/evaluator-guide/api.md) · [Architecture](docs/evaluator-guide/architecture.md)

**Demo caveat.** The [free service](docs/free-cloud-runtime.md) can sleep
after 15 minutes without traffic. Play pauses during sleep and waking can
take about a minute.

Follow a simulated T20 match ball by ball. Guests can inspect both innings,
read chat and follow the standings. Sign in to predict an over, post a
message or ask a scorecard question. The Next.js App Router, React,
TypeScript and Tailwind frontend shares one origin with two WebSocket hubs.

![Desktop match centre during a simulated chase](docs/match-centre/1440.png)

[Mobile fixture](docs/match-centre/390.png) · [Screenshot context](docs/match-centre/README.md) · [Original delivery plan](PLAN.md)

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

After installation and client generation, set `DATABASE_URL` in the current
shell to an **empty disposable MongoDB replica-set database** with a database
name. Transactions require a replica set. Use [storage setup](docs/storage.md)
for details. Set any [optional features](#configuration) in the same shell
so the gateway and its Next.js child inherit them.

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
