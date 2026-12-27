# Ask the match

Sign in and open Ask. Select an example to edit it or type a question of up to
280 characters. Try “Who is the top scorer?”, “How many extras in the first
innings?” or “What is the run rate?”. The panel displays the delivery sequence
used for the answer. Ask again to include later play.

## Scorecard questions

| Try asking | What the answer covers |
| --- | --- |
| Latest partnership? | The latest pair, runs including extras, legal balls and whether a wicket ended the stand. Earlier stands and partnership records are unavailable. |
| How many fours and sixes? | Batting boundaries in the current innings. Ask for either count separately or add “in the first innings”. |
| Who hit the most fours? | All tied leaders across the game. “Who hit the most sixes in this innings?” limits the answer to the current innings. |
| Bowling figures? | Each bowler’s wickets, runs conceded and overs in the current innings. “Best bowling figures?” ranks by most wickets then fewest runs conceded, keeping ties. |
| Compare innings | Both recorded scores and overs, plus the difference in runs. A live chase compares totals so far, without projecting a result or adjusting for balls faced. |

A missing innings produces a data availability message. Suggestions change as
the scorecard fills in and reset with the game.

## Asking a follow-up

After “Who is the top scorer?”, try “And in the first innings?” or “What
about innings 2?”. Select a suggested follow-up to edit it, then press Ask.
The panel offers recorded innings outside the last answer’s scope. You can
also type “In this innings?” to use the current innings at submission.
Each answer uses the latest committed play, so its delivery number can change.

Ask carries forward one statistic. A complete question starts a new topic.
Comparisons and chase targets have no follow-ups. Ask refuses unclear references
such as “What about him?” and requests for multiple innings in a follow-up.
Leaving the panel, changing games or signing out clears the context. After a
refusal or failed request, ask a complete question again.

These 390 px captures use the interactive panel with local fixture responses
and production styles. The [light panel](images/ask-follow-light.png) offers
both innings. The [dark panel](images/ask-follow-dark.png) shows the result
after selecting the first innings.

The [390 px light panel](images/ask-expanded-mobile.png) shows first-innings
suggestions. The [desktop dark panel](images/ask-expanded-desktop.png) adds
the comparison during the chase. These are static renders of Ask with local
fixtures and project styles, before voice capability detection.

## Voice questions

Select **Use voice** and allow microphone access. Speak one question in
English (recognition uses en-IN). Pause or select **Stop listening** to
finish. A final transcript replaces the draft. Review or edit it, then
select **Ask** or press Enter in the field. A message flags transcripts
cut to the 280-character limit.

**Cancel** keeps the original draft. Typing or picking an example during
recognition discards the voice session. Leaving Ask or changing games
also cancels listening. If the browser lacks speech recognition, denies
permission or hears nothing, use the same text field and examples.

**Use voice** uses the browser’s speech service. If it is unavailable,
sign in and choose **Record** on browsers supporting MediaRecorder and
Web Audio. Allow microphone access, speak, then stop. After 12 seconds
recording stops automatically. Cancel before stopping to discard the clip.
The browser sends mono 16 kHz PCM to the authenticated /api/voice route,
which forwards the clip to Cloudflare Workers AI Whisper for transcription.
Krikbuzz does not persist the audio. The shared limit is 100 clips per UTC day.
Only a manually submitted question reaches the Ask API.

The [listening](images/voice-listening.png) and [review](images/voice-review.png)
screenshots use an isolated Ask panel with simulated recognition. To check
a supported browser, try Stop, edit the draft and verify one Ask request
on submission. Repeat with Cancel and with microphone permission blocked.
Both should preserve existing text and send no request.

## What an answer covers

The server reads the current game through a committed match sequence before
calling the model. It reuses the scorecard built from that game's full delivery
history. A delayed reply keeps its original sequence. Changing games clears
the panel. The sequence counts attempted deliveries across games, including
wides and no-balls.

Top scorer covers both innings by default. The server counts bat runs only
and names every tied leader. Score, run rate, wickets, extras and chase target
default to the current innings. Specify the first or second innings to narrow
the question. An innings with no deliveries returns a missing-data message.

## API and limits

Send an authenticated `POST /api/matches/:id/ask` with JSON
`{"question":"Who is the top scorer?"}`. Browser sessions require a matching
origin. API clients can use bearer authentication. A grounded response includes
`answer` and `sourceSeq`. A refusal returns an explanatory `answer` without a
sequence. Responses use `Cache-Control: no-store`.

To continue a topic, echo the latest response’s optional `X-Ask-Context`
header unchanged on the next request. Discard it if the next response omits
it. The signed value binds the statistic and scope to the authenticated
request credentials, match and game. A change to the browser’s cookie header
can invalidate it. Missing or invalid context cannot resolve an innings-only
question. The server never takes figures from the header or request body.
It resolves a recognized innings follow-up directly against the stored
scorecard, without sending a transcript to the classifier.

Ask accepts a limited English vocabulary and one statistic per question.
Other matches, forecasts, arbitrary player lookups and instructions to bypass
the data fall outside its scope. Exact panel suggestions go directly to the
corresponding scorecard calculation, without a provider call or an
`aiUnavailable` flag. Matching ignores surrounding whitespace only.
Other supported questions go through the classifier. The server validates
the statistic and innings and supplies all names, numbers and answer text.

When a provider call fails, a small set of standard phrases still work.
The response flags `aiUnavailable` in that case. Unsupported phrasing
may be refused even for a statistic the scorecard contains.

Run `bun run test:unit` for classification and scorecard fixtures. After
`bun run db:generate`, run `bun run test:integration` for the authenticated
handler and a delayed model reply during a concurrent delivery. These checks
use test doubles and a disposable local replica.

The shared adapter uses `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`
as described in [ball commentary](ball-commentary.md). The Ask prompt is
bounded by the question limit and fixed instruction. Each classification
requests 64 output tokens within the adapter's 512-token ceiling.

The [mobile](images/ask-mobile.png) and [desktop](images/ask-desktop.png)
captures use a local production server without cloud credentials or a live
WebSocket gateway. A four off a no-ball gives the team five runs and the
batter four. The fallback answer shows that distinction at sequence 1.
