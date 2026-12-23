# Free cloud runtime

The gateway serves the production Next.js app and two WebSocket hubs on one
origin. Both hubs share one machine. Configure `DATABASE_URL` for the
[T20 simulator](t20-simulator.md), stored scores and [live delivery](live-feed.md).

**Demo caveat.** [Render Free](https://render.com/docs/free) sleeps after
15 minutes without inbound HTTP or WebSocket traffic. Waking can take
about a minute. Simulation will pause during sleep. Publish that caveat
beside the demo URL. Keep match history and leases in Atlas because local
files disappear on sleep and restart.

## Run locally

Use Node 22 and Bun 1.3.11. Complete the [storage setup](storage.md)
on a disposable replica and set `DATABASE_URL` in the shell. From the
repository root run

```sh
bun install --frozen-lockfile
bun run db:generate
bun run build
bun build runtime/main.ts runtime/hub.ts --target=node --packages=external --outdir=build --entry-naming='[name].mjs'
node build/main.mjs
```

Set `PORT` in the process environment to override 3000. Leave the server
running and run these from another terminal.

```sh
bun run probe http://127.0.0.1:3000
bun run probe http://127.0.0.1:3000 --50
```

The [probe](live-feed.md#delivery-probe) checks actual ball messages against
HTTP history. After the Next.js build, `bun run test:contract` starts a
disposable replica and checks 50 viewers, five-ball replay, gateway restart,
admin delivery, invalid upgrades and simulator cleanup.

## Render handoff

1. Review [render.yaml](../render.yaml) in a free Hobby workspace. Check
   remaining instance hours, build minutes and bandwidth first. Use a
   workspace without a payment method to prevent paid overflow. Select
   the Free instance and confirm manual deployment. The Blueprint declares
   one web service and no additional resources.
2. Deploy the merged commit from `main` when authorized. Configure the
   database on the server. Render supplies `PORT`, terminates TLS
   and sends HTTPS and [WSS](https://render.com/docs/websocket) to the same
   public listener. The health path is `/api/health`. The gateway checks
   Next.js once on startup. There is no scheduled traffic.
3. Set `ORIGIN` to the public HTTPS origin without credentials or query
   parameters. Run `bun run probe "$ORIGIN" --50`. Check logs for
   distinct hub PIDs and the dashboard for service memory, CPU and egress.
   Record baseline and peak usage, plus remaining quotas, with the commit.
4. Close other clients. Run `bun run probe "$ORIGIN" --sleep`.
   It samples once, waits 16 minutes in silence and probes again. During
   startup it permits up to 90 seconds for a loading page to clear.
   An unchanged boot ID fails the test. Confirm sleep in Render events
   because an unrelated restart also changes the ID. The second sample
   replays the last measured ball and checks continuity from there.
5. To roll back, restore the previous successful deployment in Render or
   suspend the new service. The gateway makes no schema changes.

## Redis check

Supply `REDIS_URL` through an ignored local environment file or a process
secret and run `bun runtime/redis-probe.ts` from a trusted machine.
Use a free provider supporting TLS pub/sub and three simultaneous
connections. The probe opens two subscribers on a unique channel, publishes
one random 36-byte message, checks both receipts, unsubscribes and closes.
It writes no keys and prints only counts, size and duration. Use
`TEST_REDIS_URL` for the opt-in contract test against a test endpoint.
Do not put connection strings on the command line. Check provider counters
before and after for chargeable commands and wire bytes. Test the atomic
chat limit separately when its implementation lands.

## Integration points

- [startRuntime](../runtime/start.ts) waits for both hub workers and a
  healthy loopback `next start`. It streams HTTP and preserves the public
  health body. `X-Runtime-Boot` changes once per gateway start. Next.js
  exiting or loss of both hubs takes down the gateway. One surviving hub
  can accept upgrades while the service awaits a restart.
- [main.ts](../runtime/main.ts) supplies `startSimulator` when storage is
  configured. Its async cleanup stops the loop and releases the lease.
  The database lease fences overlapping deployments.
- [upgrades.ts](../runtime/upgrades.ts) validates the exact `/ws` path,
  `matchId` and integer `since`, then transfers the socket, headers and
  unread bytes to a hub over Node IPC. The [feed](../runtime/feed.ts)
  shares committed events, history reads and gap checks across the hubs.

## Capacity and evidence

[Free compute](https://render.com/docs/compute-plans) provides 512 MB and
0.1 CPU. The workspace shares 750 free instance hours per month. One
continuously running service uses 744 hours in a 31-day month.
[Hobby bandwidth](https://render.com/docs/outbound-bandwidth) includes
5 GB/month. At an assumed 400 bytes per ball, 50 viewers every 2.5 seconds
for 30 days would receive 20.736 GB before overhead, commentary, assets and
provider traffic. Keep tests bounded. Continuous load at that rate exceeds
the allowance.

Day 1 observations on Windows with Node 22.16 and Bun 1.3.11

| Check | Result |
| --- | --- |
| Production gateway and Next.js plus two hub PIDs | Summed working set 224.1 MiB idle, 228.4 MiB just after the batch |
| Initial transport-only baseline | 24 ms health, 58 ms batch, 25 closes per hub |
| Local TLS Valkey 9.0.3 | Both subscribers received the publication |
| Remote Redis TLS from the development machine | Both received one 36-byte publication, 260 ms including setup and unsubscribe |
| Local live delivery | [50 viewers, replay and restart](live-feed.md#local-verification-and-rollback) |
| Render live delivery, idle wake, real memory and quota use | Pending verification with the delivery probe |

Local working sets can double-count shared pages and miss peaks. Repeat
with real match storage, simulation, persistent clients and fan-out before
accepting the two-hub topology for the demo.
