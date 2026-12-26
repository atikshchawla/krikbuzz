# Commentary filters

The picker starts on the latest deliveries in this innings. Its count includes wides and no-balls and stops at 36. Choose any started over to pin it, then choose Latest to follow recent play again. Over 3 starts at 2.1 in cricket notation. The score and current over above the list always follow play.

All includes every attempt in the selected scope. Wickets includes dismissals, Boundaries includes fours and sixes off the bat, and Highlights combines both. Extra runs alone do not qualify as boundaries. A new innings, game or match resets both controls.

When attempt 1 is missing, the list requests just the selected over from `GET /api/matches/{id}/overs/{over}?gameId=…&innings=1`. The response contains newest-first balls. Leaving the selection cancels the request. Retry repeats a failed read. Changing delivery type or receiving commentary does not refetch history. Returning to an older over can fetch it again.

The live window wins on overlap. The history read never advances the live cursor or emits a delivery cue. AI lines still use the existing recent commentary window. Older attempts show factual outcomes when a line is absent.

## Local evidence

These screenshots isolate the feed at its desktop column width and at 320 CSS pixels. A disposable fixture used the T20 reducer, mocked history and delayed commentary. The fixture is excluded from the app.

| Viewport | Light | Dark |
| --- | --- | --- |
| 320 × 750 | [Recent highlights](mobile-light.png) | [Over 3 highlights](mobile-dark.png) |
| 1440 × 900 | [Wickets](desktop-light.png) | [Boundaries](desktop-dark.png) |

Checked Tab and Enter, pressed state, no horizontal overflow, changing type within a pinned over, an unavailable over and retry, a live update during selection, and reset on game change. Over 3 returned all seven attempts including a wide.
