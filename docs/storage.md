# Match storage

## Local integration tests

Use Node 22 and Bun 1.3.11 from the repository root.

```sh
bun install --frozen-lockfile
bun run db:generate
bun run test:integration
```

Run generation again after changing [the schema](../prisma/schema.prisma).
Client generation works without a database URL. The runner downloads and
caches MongoDB Community 8.0.40 on first use (about 773 MiB on Windows).
Set `MONGOMS_SYSTEM_BINARY` to a compatible local mongod executable to reuse it.
Docker, mongosh and Atlas credentials are optional.

[The runner](../scripts/local-replica.mjs) creates a single-node replica set on
an ephemeral loopback port. It overrides `DATABASE_URL` for its child processes,
validates the schema, checks rollback, applies indexes with `prisma db push`,
seeds demo, checks the smoke command skips existing collections and runs all
Bun tests in `tests/integration`. It stops the replica set and removes the
temporary data directory after the run. This exercises transactions and
uniqueness. Replication failover and cloud network latency need separate tests.

For auth, simulator and subsequent branches, add a `*.test.ts` file under
`tests/integration`. Call `const db = testDatabase()` at file scope using
[the test helper](../tests/integration/database.ts). It uses only the local
test URL and disconnects after the suite. Give each test its own match ID via
`await seedMatch(db, matchId)` and unique account fixtures. Child processes
launched by these tests inherit the disposable database URL. Run the command
above so the replica set exists for the whole suite.

### Delivery latency regression

Run `bun run test:integration --latency` separately on an idle machine. After
setup, the runner delays replies from the disposable replica by 55 ms using
a loopback TCP proxy. The driver connects directly to the proxy so replica
discovery cannot bypass it. The delay approximates a remote database round
trip. Timer resolution, server load and packet splitting affect actual times.

The test times 12 deliveries from the simulator's pre-write timestamp until
the transaction returns. It checks the 700 ms write budget, replay equality,
an over change, an innings change, a winning chase and the next game's
opening ball. The [50-viewer probe](live-feed.md#delivery-probe) separately
checks end-to-end receipt and replay. Neither local check establishes public
Atlas latency.

Add `--stress` to `node scripts/local-replica.mjs --latency` for a 90 ms
reply delay with the same 700 ms limit. Run separately from CI load.
On Windows with MongoDB 8.0.40, the opening write after a completed chase
fell from 561 to 374 ms at 55 ms and from 871 to 592 ms at 90 ms.
The largest post-change writes were 441 and 686 ms respectively.

### Day 4 simulator measurements

The lease transaction now reads the game, cursor and open over keys under
the same Match fence. This replaces a separate snapshot transaction. The
indexed open-over read costs one reply each tick. It lets the writer void
unstarted overs in the same ordered command as the last attempt and next
target. Only the fenced writer changes over state. Each update can affect
at most one document, so extra voids cannot hide a missed attempt check.
The event timestamp still precedes the delivery transaction, and the
simulator still waits for commit before calling the gateway.

Maxima in ms from one 12-ball run per configuration on Windows, Node
22.16.0, Bun 1.3.11 and a disposable MongoDB 8.0.40 replica. Compare
`29bc623` (timing output only over #23) with `336a4d1` using the commands
above. Full tick starts at entry to `deliver` and includes the lease.

| Reply delay | Write before | Write after | Full tick before | Full tick after |
| --- | ---: | ---: | ---: | ---: |
| 55 ms | 438 | 377 | 874 | 701 |
| 90 ms | 670 | 595 | 1,356 | 1,090 |

At 90 ms the innings and chase finishes each took 670 ms before and
593 and 564 ms after. Ordinary writes still require six replies including
commit. Local timings exclude the hub and network to the viewer.

The coordinator's five **pre-change** public windows on `5aa26cb` had
50 clients and 300 samples each. Maximum receipt times were 676.5, 601.5,
569.5, 566 and 570.5 ms. Five-ball replay took 402, 367, 376, 383 and
343 ms respectively. Public results after this change remain unmeasured
here. The target is under 700 ms and the public gate remains under 1 s.

## Server integration

- [getDb()](../lib/server/db/client.ts) lazily creates one Prisma client per
  process. Use it in Node server code. Leave liveness independent of storage.
  Trim and lowercase email before both lookup and creation. Store password
  hashes and session token digests only. The default role is `fan`.
- [seedMatch(db)](../lib/server/db/match.ts) creates the two playing XIs,
  opening game and first open over atomically. Repeating the seed preserves play.
  `readMatch(db, matchId)` returns a consistent public `snapshot`, private `game`
  and lease `version`. Only send the snapshot to the client. Initialize the
  reducer from the XIs when `game.state` is empty.
- Before each tick call [acquireLease(db, matchId, owner)](../lib/server/db/delivery.ts)
  with a stable, process-unique owner. A lease lasts ten seconds and each
  renewal fences the previous version. Skip the tick on null. Read the match
  and verify the sequence, game ID and version match the lease before reducing.
  Use the same writer for admin and automatic deliveries.
- Pass `commitDelivery(db, lease, delivery)` the reduced ball, JSON state for
  the next tick and next eligible prediction target. Attempts start at one
  per over and include extras. Set `end` to `"over"` for a completed over,
  `"innings"` for the first innings ending or `{ result }` at game end.
  On game end provide a fresh UUID for the next game's first prediction
  target (innings 1, over 1). The final snapshot stays visible until the next
  ball, which creates that game and preserves the match cursor. On this
  opening delivery pass the ended game from the verified read as
  `previousGame`. The fenced sequence increment also switches the game ID.
  Reusing the teams and advertised ID avoids an update against a closed
  game, a second read and a separate cursor write. A failed insert or
  invalid over rolls back the switch with the rest of the transaction.
- Publish only the returned event after commit. A null result means the lease
  or cursor changed. Reload before trying again. The writer retries transaction
  conflicts up to three total attempts. Commentary, settlement and innings
  summary jobs reference the triggering ball ID. [Over predictions](over-predictions.md)
  conditionally write the same open over document as the delivery writer.
- The writer uses MongoDB update commands inside the Prisma transaction.
  An ordinary ball takes six database commands including commit. The over
  update and next target upsert share one command. Both must match or insert
  one document each, even when the target already exists and stays unchanged.
  Keep the insert defaults in sync with the Prisma `Over` model. The writer
  allocates the ball's BSON ObjectId before inserting it so job creation
  needs no readback.
- Capture the snapshot sequence as the high-water mark. Call
  `readBalls(db, matchId, since, through)` for ascending public events in
  `(since, through]`. Zero includes the first ball. The reader fetches pages
  of 256 and fails on a gap. It returns the full requested range in memory.

## Atlas verification and setup

Provide a named MongoDB connection through server-side `DATABASE_URL`.
Use a rotated, least-privilege account. Keep credentials in an ignored
environment file or secret store. Use an empty, separate database ending
in `_test` for `bun run db:smoke`. The command checks for existing collections
before attempting a write. It reads the probe within a transaction, deliberately
aborts and verifies the record is absent. A skipped check provides no evidence
of transaction support.

For provisioning, export the intended URL in the process environment for both
Prisma CLI and Bun. Review schema and index changes on a test database first.

```sh
bun run prisma validate
bun run db:generate
bun run prisma db push --skip-generate
bun run db:seed
```

The initial schema assumes an empty database. For existing data, back up first
and write explicit, reviewed backfills before tightening constraints. Stop on
data-loss warnings. Roll back application code independently and preserve all
match records and indexes until the previous version is verified.

Both Prisma packages are pinned to 6.19.3 for the MongoDB connector.
[Prisma's published v6 security patch window](https://www.prisma.io/dataguide/mongodb/mongodb-atlas-setup)
ended on November 19, 2026. Review support and transaction compatibility
before a production rollout.
