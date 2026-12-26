# Over predictions

Use the [replica-set storage setup](storage.md), [session settings](email-auth.md)
and [production gateway](free-cloud-runtime.md#run-locally). Predictions reuse
`DATABASE_URL` and `SESSION_SECRET`. Plain Next.js serves the API. The gateway
runs the simulator and settlement worker.

## Pick an over

Open [Predictions](http://localhost:3000/?panel=predictions) on a local
gateway or select it in the match navigation. Use Tab to reach the ranges,
the arrow keys to choose one and Enter on **Lock my pick** to submit.
The [phone](images/predictions-mobile.png) and
[desktop](images/predictions-desktop.png) captures show a selection for
over 3 after an eight-run second over earned 10 points.

Read `predictionTarget` from `GET /api/matches` or use
`GET /api/matches/demo/predictions`. The latter returns `target`, `signedIn`,
`bucket` and `recent` with `Cache-Control: no-store`. A null target means no
over is open. Guests see a null bucket and an empty list. Signed-in viewers
see their saved bucket for this target and up to three earlier picks in the
current game, including their state, runs and points.

Send JSON to `POST /api/matches/demo/predictions` using a bearer token or a
same-origin browser session. For example, when the advertised target is the
second over of the first innings, the minimum request is
`{"innings":1,"over":2,"bucket":"6-10"}`. Valid buckets are `0-5`, `6-10`
and `11+`. Include the advertised `gameId` as well to reject a stale request
when the same innings and over numbers recur. Without it the server binds
the request to the advertised game on the first transaction attempt.

The API returns 201 with the saved bucket, 400 for invalid input, 401 for
missing or invalid authentication, 403 for a foreign cookie write, 404 for
an unknown match, 409 for a duplicate or closed target, or 503 on temporary
failure. After an uncertain response, read the current pick before retrying.
Never resubmit automatically after login. The [panel](../app/predictions-panel.tsx)
uses `/login?panel=predictions`, reads the target again and always sends its
game ID. It disables writes when the feed is disconnected.

## Locking and scoring

The [service](../lib/server/predictions.ts) groups requests arriving behind
an active transaction into batches of at most 100 per match and Prisma client.
Only the database can commit a pick. Each batch checks the current target,
excludes duplicates, then increments the MongoDB-only `Over.submissions`
counter if the over is open with zero attempts. This forces a write conflict
with the first ball or a void. The counter and unique predictions commit
together. No new indexes or backfill are required.

The closing delivery adds a `settlement` job keyed by ball ID to the existing
job insert. The [worker](../lib/server/settlement.ts) polls the indexed queue
at startup, on simulator over commits and every three seconds when idle. It uses the final over total,
including wides, no-balls, byes and leg byes. A started over scores even if
the innings finishes early. Unstarted overs become void and receive no points.

| Pick | 0–5 runs | 6–10 runs | 11+ runs |
| --- | ---: | ---: | ---: |
| 0–5 | 10 | 3 | 0 |
| 6–10 | 3 | 10 | 3 |
| 11+ | 0 | 3 | 10 |

Job completion, `Over.settledAt`, individual awards and game-specific standing
increments share one transaction. A failure rolls them all back. The worker
defers failed jobs for ten seconds and continues with other overs. A crash
leaves unfinished jobs available at restart. The optional `onSettled(gameId)`
callback runs after commit. A consumer should reload standings on reconnect
because a process can stop between commit and notification.

## Verify and roll back

Run the [CI commands](../README.md#verification) and the separate
[latency test](storage.md#delivery-latency). The replica tests cover races
between independent clients, a burst of 50 fans, full and partial overs,
concurrent settlement, replay, voiding and rollover. The HTTP tests exercise
the production handlers with local sessions. These checks use disposable data.

To roll back, restore the previous web and gateway builds together. Preserve
predictions, standings, overs and jobs. The old writer does not enqueue
settlement. If an open over with picks closes during rollback, reconcile
its missing job from the closing ball ID before re-enabling predictions.
