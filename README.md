# Krikbuzz Live

T20 match centre built with Next.js App Router, React, TypeScript and Tailwind.
Guests can follow the live score and recent deliveries at `/`. The
[gateway](docs/free-cloud-runtime.md) runs the simulator and both WebSocket
hubs. See [live delivery](docs/live-feed.md) for replay and smoke tests and
[the delivery plan](PLAN.md) for the evaluator contract.

## Local development

Use Node.js 22 and Bun 1.3.11. Bun manages packages and runs tests. Node runs
Next.js. No account, database or provider credentials are needed to get started.

```sh
bun install --frozen-lockfile
bun run db:generate
bun run dev
```

Plain Next.js serves HTTP. Without a database the home page shows a retry
option. For the live match, follow the [storage setup](docs/storage.md)
and [gateway commands](docs/free-cloud-runtime.md#run-locally). The contract
suite runs the complete stack against an isolated replica without credentials.

Open [the app](http://localhost:3000) or [the health endpoint](http://localhost:3000/api/health).
Health returns HTTP 200 with exactly `{"status":"ok"}` and `Cache-Control: no-store`.
It checks whether the web process can respond. It does not contact MongoDB,
Redis or any cloud provider.

## Verification

CI runs the following after the frozen install on pull requests to main and
pushes to main.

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
| `REDIS_URL` | TLS URL using `rediss://` |
| `SESSION_SECRET` | At least 32 random characters |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | All three [Google sign-in settings](docs/google-login.md) together |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Both [Workers AI settings](docs/ball-commentary.md) together on Workers Free |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Both [wicket alert keys](docs/wicket-push.md) together |
| `RENDER_EXTERNAL_URL` | Public HTTPS origin used as the Web Push subject |

## Shared contracts

Use type-only imports from [lib/contracts.ts](lib/contracts.ts) in servers and
clients. Validate untrusted input at each route. The types describe parsed
values and public JSON. Innings and over numbers start at one. A replay
cursor of zero includes all deliveries. Only a `ball` event advances the
per-match cursor, including across games. Keep commentary references in
`ballSeq` and refresh auxiliary data independently on reconnect.
