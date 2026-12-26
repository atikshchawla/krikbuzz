# Release checks · 27 December 2026

The local rehearsal passed at `1edf7eec0248da7dfca37d552f86f67e1850f7ba`. The machine ran Windows, Node 22.16.0, Bun 1.3.11, Redis 8.12.2 and MongoDB 8.0.40. [CI](../../.github/workflows/ci.yml) uses Ubuntu and Redis 8 Alpine. These results cover loopback traffic, disposable data and mocked inference only.

## Reproduce the workflow

Start from a clean checkout of the tested revision without installed dependencies, application environment files or credentials. Leave `DATABASE_URL`, `REDIS_URL` and `TEST_REDIS_URL` unset. In an empty temporary directory in a separate terminal, start a dedicated Redis on an unused port. Stop it with Ctrl+C after testing.

```sh
redis-server --bind 127.0.0.1 --port 59283 --save "" --appendonly no
```

Run the following from the checkout. Match the port to your instance. In PowerShell replace the export with `$env:REDIS_TEST_PORT="59283"` and `$env:NEXT_TELEMETRY_DISABLED="1"`. Stop on any failure. The [replica runner](../../scripts/local-replica.mjs) downloads or reuses the MongoDB binary, creates a fresh replica per invocation, validates the schema, checks transaction rollback, applies indexes, seeds and tears down the fixture.

```sh
export REDIS_TEST_PORT=59283 NEXT_TELEMETRY_DISABLED=1
bun install --frozen-lockfile
bun run db:generate
bun run lint
bun run typecheck
bun run test:unit
bun run test:integration
bun run test:live
bun run build
bun run test:contract

# Additional checks, sequentially on an idle machine
bun run test:live --stress
bun run test:integration --latency
bun run test:integration --latency --stress
```

## Recorded results

Frozen install (452 packages), Prisma Client 6.19.3 generation, lint, typecheck and Next 16.5.3 production build passed. Unit tests passed 126/126 and integration tests passed 56/56. Contracts passed 28 with zero failures and one skip, the optional external TLS Redis probe. Both local Redis contracts ran. The 50-viewer step took 17.47 seconds including setup, within CI's two-minute limit.

The [game fixture](../../tests/performance/live.ts) checked 244 attempts through a tie and two balls of the next game. Both runs matched stored history with zero losses, duplicates, ordering errors or fallback copies. Separate replay checks returned 243 and 3 balls. The table measures writer start to live receipt in milliseconds. Every live sample must be below 1,000 ms.

| Viewers per hub | Live receipts | Restart replays | p50 | p95 | Max |
| --- | ---: | ---: | ---: | ---: | ---: |
| 25 + 25 | 12,200 | 0 | 21.871 | 28.558 | 46.251 |
| 60 + 60 | 28,980 | 300 | 26.603 | 70.613 | 228.865 |

Stress added 32 chat messages every eighth ball and killed one hub after sequence 121. All 60 affected viewers rejoined after sequence 126 and replayed five balls each. Catch-up took 1,077.394 ms from the kill and 91.908 ms from reconnect initiation. The live timing gate excludes those replays.

In each run an injected HTTP 429 delayed the first summary while scoring continued. Advancing the worker clock by 61 seconds allowed recovery. Four mock calls yielded 244 stored commentary lines and three highlights per innings with no missing lines. Integration tests also checked local circuit rejection, retry, persisted reservations and reuse after worker restart.

The [latency regression](../../tests/performance/delivery.test.ts) passed with 12 writes at each simulated MongoDB reply delay, including replay equality and over, innings and game transitions. With 55 ms delay, pre-write to return peaked at 389 ms. With 90 ms delay it peaked at 654 ms. Both cleared the strict 700 ms write limit. Full ticks including lease and reads peaked at 727 and 1,209 ms respectively. These timings do not establish remote database or public viewer latency.

## Prior-build recovery

The candidate, its parent `3f3d976` and the candidate again returned identical match snapshots and ordered history from one disposable replica at sequence 2 with five runs. The parent differs only in match-sounds UI, tests and screenshots. This checks read compatibility across process replacements. Older writers, incompatible migrations and backup restoration remain untested.

<details>
<summary>Repeat the recovery drill in a POSIX shell</summary>

Keep the candidate build above. Use an unused port 59284 and a separate temporary directory for the previous build. The script creates its own loopback replica, seeds once and stops each server before the next starts. Remove the temporary build directory after the drill.

```sh
set -e
previous=$(mktemp -d)
git archive 3f3d9768e39cc11875de7f7a1cab3ff08ef94a26 | tar -x -C "$previous"
(
  cd "$previous"
  bun install --frozen-lockfile
  bun run db:generate
  bun run build
)
node - "$previous" <<'NODE'
const { MongoMemoryReplSet } = require("mongodb-memory-server-core")
const { spawn } = require("node:child_process")
const { once } = require("node:events")
const assert = require("node:assert/strict")
async function check() {
  const rs = await MongoMemoryReplSet.create({
    binary: { version: "8.0.40" }, replSet: { count: 1, ip: "127.0.0.1" }
  })
  try {
    const env = { ...process.env, DATABASE_URL: rs.getUri("recovery_test"), NEXT_TELEMETRY_DISABLED: "1" }
    async function bun(...args) {
      const child = spawn("bun", args, { env, stdio: "inherit", windowsHide: true })
      assert.equal((await once(child, "exit"))[0], 0)
    }
    await bun("run", "prisma", "db", "push", "--skip-generate")
    await bun("run", "db:seed")
    await bun("-e", `
      import { getDb } from "./lib/server/db/client"
      import { deliver } from "./lib/server/simulator"
      const db = getDb()
      for (const batRuns of [1, 4]) {
        if (!await deliver(db, "demo", "drill", { batRuns })) throw Error("Delivery failed")
      }
      await db.$disconnect()`)
    let baseline
    for (const cwd of [process.cwd(), process.argv[2], process.cwd()]) {
      const server = spawn(process.execPath, [
        "node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "59284"
      ], { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] })
      const closed = once(server, "exit")
      try {
        let output = ""
        for await (const chunk of server.stdout.iterator({ destroyOnReturn: false })) {
          output += chunk
          if (output.includes("Ready in")) break
        }
        assert.match(output, /Ready in/)
        async function get(path) {
          const res = await fetch("http://127.0.0.1:59284/api/matches" + path, { signal: AbortSignal.timeout(10000) })
          assert.equal(res.status, 200)
          return res.json()
        }
        const { matches } = await get("")
        const { balls } = await get("/demo/balls?since=0")
        assert.equal(matches[0].seq, 2)
        assert.equal(matches[0].score.runs, 5)
        assert.deepEqual(balls.map(b => b.seq), [1, 2])
        assert.deepEqual(balls[1].score, matches[0].score)
        baseline ??= { matches, balls }
        assert.deepEqual({ matches, balls }, baseline)
        console.log(cwd, "snapshot and replay verified")
      } finally {
        server.kill()
        await closed
      }
    }
  } finally {
    await rs.stop()
  }
}
check().catch(error => { console.error(error); process.exitCode = 1 })
NODE
```

</details>

## Data-preserving rollback

1. Pause mutations, the simulator and workers. Confirm the old writer has relinquished its lease. Record the running revision, match and game IDs, last committed sequence, score and pending jobs. Preserve a consistent database backup and the current artifact.
2. Check both revisions' schema, indexes, event and job formats, and configuration against a disposable copy. If compatibility is uncertain, keep writes paused and fix forward. Never reset, reseed, force a schema push, flush Redis or overwrite newer writes with an old backup during a code rollback.
3. Start the compatible previous build with writers disabled. Compare the snapshot and ordered replay through the recorded cursor. Verify pending jobs and deduplication before resuming one simulator owner and its workers. Check that the next delivery advances exactly once and reconnecting viewers catch up.
4. On mismatch, stop writes, preserve both artifacts and return to the last compatible reader. Rehearse any required restore separately and reconcile later writes before considering a data change.
