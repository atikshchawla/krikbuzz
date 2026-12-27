# Full-match delivery probe

Run against an authorized, disposable gateway with two hubs and an active
demo simulator. Allow room for 51 WebSockets. At 2.5 seconds per delivery,
waiting for the current game and watching the next can take about 20 minutes.

```sh
bun run probe http://127.0.0.1:3000 --full-match
```

Supply a bare origin without credentials, path, query or fragment. HTTP is
limited to loopback. Use `--full-match` alone. The [short probe](live-feed.md#delivery-probe)
still accepts the default two viewers, `--50` or `--100`, optionally with
`--sleep`. Duplicate, unknown and conflicting flags fail before network access.

## What a pass covers

1. All 50 persistent viewers subscribe from the initial demo sequence.
   Both hub IDs must appear in the upgrade headers. Once every viewer has
   received a ball, a second snapshot establishes the baseline. This skips
   startup replay and the rest of the baseline game for latency.
2. Timing starts at the first attempt of the next game and includes the
   first attempt of the game after that. Both innings must end on a valid
   score boundary. Every attempted delivery counts, including extras.
3. After all viewers see rollover, one additional socket requests the
   final ball and the following opener. Its handshake and catch-up time
   are reported separately. All live balls from the initial cursor through
   rollover and both replay balls must match HTTP history field for field.
   History may advance during replay. Its sequence must remain contiguous.
4. Gaps, duplicates, reordering, early disconnects, missing hubs, invalid
   boundaries and history differences fail the command. The probe allows
   640 balls per socket including startup, 25 seconds per common delivery
   and 30 minutes from startup to rollover. Final replay and history reads
   have separate 25-second and 10-second limits. Sockets close on exit.

## Reading the result

Standard output contains one JSON object on completion. Check the exit
code too. Any adjusted receipt delay **at or above 1,000 ms** fails after
printing the report. Earlier failures write a diagnostic to standard error.

- `hubs` counts live viewers on hubs 1 and 2. `baseline` is the second
  snapshot sequence. `firstSeq` through `lastSeq` cover `gameId`.
  `through` is the opening sequence of `nextGameId`.
  `samples` equals 50 × (`gameDeliveries` + 1).
- `healthMs` includes wake time. The fastest of three health requests
  supplies `boot`, `rttMs` and `offsetMs` (gateway time minus the client
  midpoint). `uncertaintyMs` is half that round trip. This estimates
  network asymmetry at sampling time and excludes later clock drift.
- `p50Ms`, `p95Ms`, `p99Ms` and `maxMs` use nearest rank across live
  receipts. Each delay is client receipt time plus offset minus the
  pre-write timestamp. This includes database work and excludes rendering.
  `atOrAbove1s` counts failures without subtracting uncertainty.
- `replayed`, `replayHub` and `replayMs` describe the separate replay.

## Fast local check

```sh
bun test ./tests/contract/full-match-probe.test.ts
```

The fixture runs the Node CLI against an ephemeral loopback server with
synthetic hub headers and accelerated games. It exercises the checks and
short modes without a database or external services. It cannot establish
real hub distribution, sustained capacity or production latency.
