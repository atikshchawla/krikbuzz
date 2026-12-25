# Current game leaderboard

Open `/?panel=leaderboard` to see the standings as a guest. Sign in from
the panel to return to the same view with your rank and points. The
panel uses the session user ID to identify your row, so duplicate display
names are safe. A fan with no scored prediction is unranked. A scored
prediction worth zero points still earns a place.

`GET /api/matches/:id/leaderboard` is public and uncached. It returns
`{ gameId, standings: [{ userId, name, points, rank }] }`, with an empty
list before the first results. A missing match returns 404 and a storage
failure returns 503. The read transaction captures the current game,
its standings and public display names. Personalization stays in the panel.

Higher scores come first. Equal scores share a place and appear in ascending
user ID order. For example, scores of 23, 20, 20 and 13 rank 1, 2, 2 and 4.
The innings break preserves standings. The next game's first ball switches
the game ID and clears the panel while retaining earlier results in storage.

The predictions panel links back to the full table. Its existing uncached
GET response includes `standing` with the signed-in fan's points and rank,
or `null` for a guest or unranked fan. That read counts strictly higher
scores in the same transaction as the fan's recent picks.

The settlement worker calls the leaderboard publisher after commit.
The publisher serializes reads to preserve update order and skips games
that are no longer current. Shutdown drains pending reads after the worker
stops. A failed broadcast does not rerun scoring.

Both hubs forward the same public `leaderboard` event with `matchId`,
`gameId` and `standings`. These messages never advance the ball cursor.
The panel reads a fresh snapshot on mount and socket open. It ignores
events from other games and discards a pending HTTP result if a live
update arrived during that request. While reconnecting, the panel keeps
the last known scores visible. A lost update is repaired on the next
successful broadcast, reconnect or panel visit.

## Verification

The [mobile](images/leaderboard-mobile.png) and [desktop](images/leaderboard-desktop.png)
captures show a local test fan after an over earned three points. The
other five rows are fixtures. The open panel changed from unranked to
fifth place without navigation, matching the predictions response.

After the [local database setup](storage.md), run `bun run test:unit` for
personal and guest rendering and `bun run test:integration` for ties, game
isolation and late settlement callbacks. Run `bun run build` followed by
`bun run test:contract` for public routing and the game transition.
The feature uses the existing Standing index and session endpoint.
No new environment variables or migration are required.
Roll back the gateway and web build together to the previous release.
The existing settlement worker can continue updating stored standings.
