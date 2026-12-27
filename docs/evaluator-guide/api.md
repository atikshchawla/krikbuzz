# HTTP and WebSocket reference

[Walkthrough](README.md) · [Route handlers](../../app/api) · [JSON types](../../lib/contracts.ts)

Use the local gateway on port 3000. The examples assume a seeded `demo`
match. IDs are strings. Innings and overs start at one. A match can span
many games, so keep both `matchId` and `gameId`.

## HTTP limits and browser features

Login, signup, Ask, chat and prediction writes accept up to 8,192 bytes of
JSON. Push subscription requests (POST, PUT and DELETE) accept 4,096 bytes.
Count the full UTF-8 body, including whitespace. Once the existing access,
rate and content-type checks pass, an oversized declared length or streamed
body returns HTTP 413 with `Cache-Control: no-store` and
`{"error":"Request body too large."}`. Chunked uploads have the same limits.
Field validation still applies within those limits.

Next responses disable MIME sniffing and framing and send only the origin
as a referrer on cross-origin HTTPS requests. The permissions policy disables
camera and geolocation while allowing same-origin microphone and native
sharing. No script or connection policy is added. These limits apply to
JSON readers, leaving WebSocket upgrades and bodyless actions unchanged.

## Read a snapshot and resume

Run this in the browser console on the local match page. It requests only
the last few attempts, then follows new ones. A commit between the two
requests is covered by the socket replay.

```js
const { matches } = await (await fetch("/api/matches")).json()
const demo = matches.find(m => m.matchId === "demo")
let cursor = Math.max(0, demo.seq - 3)
const history = await fetch(`/api/matches/demo/balls?since=${cursor}`)
if (!history.ok) throw new Error(`History HTTP ${history.status}`)
const { balls } = await history.json()
function apply(ball) {
  if (ball.seq <= cursor) return
  if (ball.seq !== cursor + 1) throw new Error(`Missing ball ${cursor + 1}`)
  console.log(ball.seq, ball.score)
  cursor = ball.seq
}
balls.forEach(apply)
const url = new URL("/ws", location.href)
url.protocol = location.protocol === "https:" ? "wss:" : "ws:"
url.search = new URLSearchParams({ matchId: "demo", since: String(cursor) })
const socket = new WebSocket(url)
socket.onmessage = ({ data }) => {
  const event = JSON.parse(data)
  if (event.type === "ball") apply(event)
  else console.log(event.type, event)
}
```

Stop with `socket.close()`. This example stops short of automatic recovery.
For a real client, close on a gap and reconnect with backoff from the last
contiguous sequence. Refresh auxiliary panels over HTTP on reconnect.

### Guest reads

```sh
curl -i http://localhost:3000/api/health
curl -i http://localhost:3000/api/matches
curl -i "http://localhost:3000/api/matches/demo/balls?since=-1"
```

Expect 200 with `{"status":"ok"}`, 200 with `{matches}` on a working replica,
and 400 with `{"error":"Invalid since"}`. Health checks the web process only.
Each snapshot includes teams, innings, `seq`, `score` and a nullable
`predictionTarget`. Append these GET paths to `/api/matches/demo`.

| Path | Result |
| --- | --- |
| `/balls?since=42` | `{balls}` in ascending sequence after 42 through the captured head. Omission defaults to zero and can return the whole history. |
| `/overs/2?gameId=<gameId>&innings=1` | `{balls}` newest first. URL-encode the snapshot game ID. Overs range from 1 to 20. |
| `/commentary` | `{enabled, lines}` |
| `/summaries` | `{gameId, enabled, summaries}` with optional `previousGameId` |
| `/chat` | `{messages}`, latest 50 in chronological order |
| `/predictions` | `{target, signedIn, bucket, recent}` with personal fields populated for a session |
| `/leaderboard` | `{gameId, standings}` with user ID, name, points and rank per row |

History accepts a single nonnegative safe integer written in decimal digits.
An unknown match returns 404 on that route. Storage failure returns 503.

### Socket messages

Open a native WebSocket at `ws://localhost:3000/ws?matchId=demo&since=42`
(use `wss` on HTTPS). Both parameters are required. The URL subscribes the
client. No initial message is needed. Example JSON frames, with illustrative IDs and figures:

```json
{"type":"ball","matchId":"demo","gameId":"g1","seq":43,"innings":1,"over":8,"attempt":1,"striker":"A","nonStriker":"B","bowler":"C","batRuns":4,"extras":{"wides":0,"noBalls":0,"byes":0,"legByes":0},"wicket":null,"timestamp":"2026-12-01T10:02:09.000Z","score":{"runs":60,"wickets":2,"legalBalls":43,"target":null}}
```

```json
{"type":"commentary","matchId":"demo","ballSeq":43,"text":"Four through cover."}
```

Only `ball` advances the cursor, including on extras and game changes. Use its
stored score. Join delayed commentary by `ballSeq`. Other frames include
`chat` with `message`, `leaderboard` with `gameId` and `standings`, `summary`
with game, innings and three highlights, and [`viewers`](../../runtime/feed.ts)
with a connection count. These updates have no replay guarantee.

## Sessions and writes

Use JSON with `Content-Type: application/json`. [Sign up](../email-auth.md)
at `POST /api/auth/signup` with name, email and password or log in at
`POST /api/auth/login` with email and password. Both return `{token,user}`.
Use the same-origin session cookie or `Authorization: Bearer <token>`.
Keep tokens out of logs. Read `GET /api/auth/session` and end the session
with `POST /api/auth/logout` (204).

| Signed-in POST under `/api/matches/demo` | Example JSON | Expected behavior |
| --- | --- | --- |
| [`/predictions`](../over-predictions.md) | `{"gameId":"g1","innings":1,"over":2,"bucket":"6-10"}` | Substitute the current target. Skip null targets. Buckets are `0-5`, `6-10`, `11+`. 201 saves the bucket. A duplicate or closed over returns 409. |
| [`/chat`](../fan-chat.md) | `{"text":"Great catch!"}` | 201 with `{message}`. Respect `Retry-After` on 429. Moderation or Redis outages can return 503. |
| [`/ask`](../ask.md) | `{"question":"Who is the top scorer?"}` | `{answer}` with optional `sourceSeq` and `aiUnavailable` |

[Wicket alerts](../wicket-push.md) use a device subscription without login.
`GET /api/push` returns `{publicKey}` (possibly null). Send the browser
subscription JSON to the same origin at that path with POST to check,
PUT to enable or DELETE to disable. Keep endpoint and key material private.
