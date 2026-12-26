# Innings summaries

The match feed opens the newest summary first. Expand an older innings with
Enter or Space. The previous game stays available because a new game starts
on the next delivery. The offline scorecard stores no summaries.

## Evidence and availability

The gateway consumes the existing summary job keyed by the final ball ID.
It reads only that game and innings through the final sequence. Cumulative
scores supply final figures, legal balls, target and result. Differences
between successive scores include extras in the best over. The earliest
over wins ties. The first wicket comes from a recorded dismissal.

Workers AI receives short numbered facts and selects three distinct IDs.
The server maps those IDs to verified phrases and evidence. Model prose,
duplicate IDs and out-of-range IDs are rejected. Short innings offer score,
legal balls and result even if a wide ends the chase before a legal ball.
Each stored highlight cites its supporting ball sequences. Summary also
records the configured model and creation time.

With Cloudflare configured, the gateway checks at startup and on simulator
innings commits. It checks again three seconds after processing a job or
15 seconds after an empty scan, with one in-flight job per process. The shared generator enforces its summary
budget, timeout and circuit breaker. Each claim allows one request. Invalid
or unavailable replies trigger retries after one, two and four minutes,
then at most once per hour per job until recovery. A 30-second lease protects
the transaction that saves the unique summary and completes its job.
Only a successful commit publishes a summary event.

GET `/api/matches/{id}/summaries` returns the current game ID, previous game
ID when available, AI configuration status and up to four summaries. The
feed refreshes on connect, innings changes, completion and game reset.
Missing summaries can remain pending during a provider outage. Previously
saved summaries remain readable with AI disabled.

## Verification

Run `bun test tests/unit/summary.test.ts tests/unit/summary-view.test.tsx`
and use `bun run test:integration` for the disposable MongoDB suite.
The integration tests inject model replies and exercise rollover, retry,
competing claims and expired leases. They do not measure cloud availability.

[Mobile fixture](images/summary-mobile.png) · [Desktop fixture](images/summary-desktop.png)

Revert the feature to stop consumption and remove the UI and endpoint.
No schema rollback is needed. Unfinished jobs remain queued.
