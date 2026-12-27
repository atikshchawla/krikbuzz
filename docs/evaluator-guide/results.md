# Day 5 evaluation · 27 December 2026 IST

[Public demo](https://krikbuzz-48vx.onrender.com) · [Repository](https://github.com/atikshchawla/krikbuzz) · [Setup](../../README.md#run-the-live-match) · [API](api.md) · [Architecture](architecture.md) · [Release checks](release-checks.md)

**All 50 viewers received all 248 balls of one public game in order.**
The coordinator tested [1edf7ee](https://github.com/atikshchawla/krikbuzz/commit/1edf7eec0248da7dfca37d552f86f67e1850f7ba),
before the branding and loading changes in [#46](https://github.com/atikshchawla/krikbuzz/pull/46).
These are warm measurements. Free hosting can sleep after 15 idle minutes,
pausing play. Allow about a minute to wake before the walkthrough.
Continuous availability and cold-start time remain unverified.

## Public spot check

On 27 December 2026, the public demo at [c32f7f6](https://github.com/atikshchawla/krikbuzz/commit/c32f7f6)
loaded in an incognito window. The standard [probe](../live-feed.md#delivery-probe)
with `--50` split viewers 25 + 25 across the hubs. Six balls produced
300 client deliveries. Clock-adjusted latency was **527.5 ms p50,
538.5 ms p95 and 541.5 ms maximum** with a 119 ms calibration round trip.
A separate five-ball replay took **477 ms**. Timing starts at the pre-write
timestamp and ends at socket receipt. Clock asymmetry can affect the estimate.
This short sample is separate from the older full-game evidence below.

## Three-minute walkthrough

Prepare two windows and a disposable signed-in fan session. Keep one window
on Feed. Use the [evaluator guide](README.md) for prerequisites and screenshots.

| Time | What to show |
| --- | --- |
| 0:00–0:35 | Compare the next delivery and score in both windows. Open Scorecard and reconcile runs, extras and legal balls. |
| 0:35–1:10 | Lock a prediction for an open over. Show the locked pick and compare a settled pick with Leaderboard. If no over is open, show recent picks. |
| 1:10–1:45 | Show Chat in both windows. Ask “Who is the top scorer?” and check the answer against the scorecard at the cited sequence. |
| 1:45–2:25 | Take one window offline for several deliveries. Reload to show the saved score and timestamp. Reconnect and compare with the uninterrupted feed. |
| 2:25–3:00 | Show the [replay example](api.md), explain the cursor across games and review the latency table below. Point out the outstanding device checks. |

## Mock evaluation

The [acceptance table](../../PLAN.md#acceptance-evidence) sets **100 core
points plus up to 30 bonus points**. The weights below are available points.
No marks have been awarded. Local results come from the [release rehearsal](release-checks.md)
and [earlier regression checks](../live-evaluation.md#regression-evidence).

| Category | Maximum | Evidence and remaining checks |
| --- | ---: | --- |
| Auth and roles | 10 | Local [email and access tests](../../tests/integration/email-auth.test.ts). Day 4 Google cancellation was simulated. Real consent and callback remain untested. |
| Feed | 12 | Public chase and rollover below. The local fixture also covered a tie and the next game. Stored timestamps alone cannot establish continuous play. |
| Realtime | 20 | Both hubs delivered matching payloads for a full game. Replay was measured separately. Clock uncertainty limits the one-second claim. |
| Predictions | 15 | Local [race and settlement tests](../../tests/integration/predictions.test.ts) covered simultaneous picks, first-ball extras, partial overs, retries and fresh standings. |
| Chat | 10 | Local checks covered cross-hub delivery, sixth-attempt throttling, recovery, moderation rejection and provider failure. [Storage tests](../../tests/integration/chat.test.ts) checked approved-only history. |
| AI | 18 | Public commentary and highlight counts below. Local [Ask tests](../../tests/integration/ask.test.ts) and simulated quota recovery supplement those counts. Coverage alone cannot establish answer quality. |
| Engineering | 15 | Clean local build, lint, typecheck, 126 unit, 56 integration and 28 contract passes. Optional external TLS Redis check skipped. Browser checks below leave screen-reader use unverified. |
| Bonuses | Up to 30 | Offline reload and recovery passed in Chrome. [Wicket push](../wicket-push.md) and [voice Ask](../ask.md#voice-questions) still need device checks. |

## Public delivery and replay

Both historical runs below used `1edf7ee`.

| Run | Clients by hub | Balls × clients | p50 | p95 | Maximum | Five-ball replay |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Day 5 full game | 26 + 24 | 248 × 50 = 12,400 | 422.5 ms | 483.5 ms | 946.5 ms | 638 ms |
| Day 4 standalone `--100`, same revision | 50 + 50 | 6 × 100 = 600 | Unreported | 541 ms | 542 ms | 365 ms |

The checked-in [probe](../../runtime/probe.ts) times six balls even with
`--50`. The coordinator discarded an interrupted run and used a fresh,
bounded in-memory extension for Day 5. It waited for the next game, timed
sequences 11828–12075 inclusive and stopped on 12076. The extension is
absent from this checkout. The 100-client run covers only six balls.

Every Day 5 live payload matched HTTP history in full. There were zero
losses, duplicates, out-of-order deliveries or adjusted samples at or above
1,000 ms. A separate returning connection with `since=11825` received
11826–11830 across the game boundary in 638 ms, excluded from live timing.

Latency equals socket receipt time plus 3,470.5 ms minus the server's
pre-write ball timestamp. The offset came from the fastest of three health
requests (107 ms round trip). The measurement includes database work and
ends before rendering. It cannot isolate commit time. Asymmetric network
delay and clock drift could affect the estimate. Half the selected round
trip equals the 53.5 ms margin below one second at the maximum.

Database readback showed **169/7 in 120 legal balls versus 170/6 in 112**.
The largest gap between consecutive ball timestamps was 2,780 ms.
All 248 attempts had commentary and each innings had three highlights.

## Browser and storage follow-up

Day 5 Chrome checks passed at 320, 390, 768 and 1440 CSS pixels in both
themes, including keyboard panel navigation, offline reload and recovery.
Day 4 microphone denial was simulated. Phone installation, background push
delivery and opt-out on a device, and real speech transcription remain open.

Logical database size rose from 8,654,806 bytes at 11,548 balls to 9,065,765
at 12,080. That is 410,959 bytes over 532 balls, roughly **772 bytes per
ball** across all writes in this interval. Physical storage, indexes and
future workload can differ. Monitor actual quota use. Before pruning any
completed games, archive them, test restoration and verify replay, standings
and pending job dependencies. Preserve active games and supported reconnect
cursors. No data was deleted.
