# T20 simulator

## Running the demo

Use Node 22 and Bun 1.3.11. Configure a named replica-set database in
`DATABASE_URL` and apply the [storage setup](storage.md) first. Never use a
shared database for local tests. Start the [production gateway](free-cloud-runtime.md)
to run the simulator. The gateway seeds `demo` once and schedules one attempted
delivery every 2.5 seconds. Plain `next start` serves HTTP only. Without the
database setting the gateway still serves health checks, but live scores
and [WebSocket replay](live-feed.md) require storage.

Each tick acquires or renews a 10-second lease. The writer checks the lease
version, sequence and game before scoring. The storage transaction checks
them again, commits the event, over, snapshot and jobs together, then returns
the public event. A busy writer skips the tick. A graceful stop drains the
write and releases its lease. After a crash a new owner may need to wait for
expiry. Sleeping produces no deliveries and wake-up never backfills time.

The [reducer](../lib/t20.ts) uses the seeded XIs and rotates five bowlers.
It models wides, no-balls, free hits, byes, leg byes and striker dismissals.
The generator samples caught and bowled dismissals. It does not simulate
every cricket law. The current game's public score remains visible on the
last ball of an innings or game. Private state stores the next position.
The next tick opens the chase or game without an empty transition tick.
The final over advertises the next innings or game's opening over. Earlier
finishes switch the prediction target immediately.

## Public reads and live feed handoff

- `GET /api/matches` returns `{matches}`. Select the entry with `matchId`
  equal to `demo`. Use its score, prediction target and sequence together.
  Pass its score to `scoreMetrics` for overs and unrounded run rate.
- `GET /api/matches/demo/balls?since=0` returns `{balls}` in ascending order.
  Omitting the cursor also starts at zero. Invalid or duplicate cursors
  return 400. Missing matches return 404. Storage failures return 503.
  Both reads use `Cache-Control: no-store`.
- Pass a synchronous enqueue function as `onBall` to
  [startSimulator](../lib/server/simulator.ts) in the gateway. It receives
  only committed `BallEvent` objects. Keep socket I/O off the tick path.
  A null result from `deliver` means the write lost its fence or lease.
- Subscribe and buffer before capturing `readMatch(db, id).snapshot.seq`
  as the high-water mark. Use `readBalls(db, id, since, through)` for
  contiguous replay, then apply buffered events above that mark. Repair
  gaps and missed final publishes against storage. Only committed balls
  advance the cursor, including across game boundaries.
- With [authentication](email-auth.md) configured, send an admin bearer
  token to `POST /api/matches/:id/simulate` to commit one delivery and
  return the public ball. No body is needed. Missing or invalid sessions
  return 401, fans 403, unknown matches 404 and lost lease races 409.
  The gateway generates a fresh owner ID at boot and passes it to the
  Next child via `KRIKBUZZ_SIMULATOR_OWNER`. Leave this internal variable
  unset in deployment configuration. Each process uses the same fenced
  writer, and only the gateway runs a timer. Admin events committed by
  Next are visible through storage, so include them in the hub's
  high-water checks even when the gateway callback is quiet.

## Verification

Run `bun run db:generate`, `bun run test:unit` and `bun run test:integration`.
Build with `bun run build` before `bun run test:contract`. The integration
and match HTTP suites each start a disposable MongoDB replica. The first run
downloads the MongoDB binary unless one is cached.

A local smoke run of the bundled gateway and production Next.js server
used one disposable replica across two boots. Each time, reading history
after five ticks recovered exactly five new events. The first boot returned
sequences 1 through 5, the second 6 through 10. Eight within-boot timestamp
intervals ranged from 2,487 to 2,516 ms. These measure delivery generation.
A repeat with auth enabled returned 403 for a fan, committed sequence 11
for an admin and continued automatically at sequence 12.
Public hosting, Atlas latency, sleep recovery and WebSocket delivery still
need independent verification.

For rollback, restore the prior gateway build and leave collections, indexes
and the cursor intact. A stopped writer's lease expires automatically.
