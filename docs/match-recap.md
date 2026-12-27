# Archived match recap

Open a completed game in Match history after rollover. The result is the
stored game result. Each innings shows runs, wickets and overs from the
archived scorecard, followed by the highest individual score and balls
faced. Equal scores use batting order. If nobody scored off the bat,
the player line is omitted.

Only the line marked **AI-selected** comes from the saved
[innings summary](innings-summaries.md). The page takes the first selected
fact other than the score or legal ball count from each three-item summary.
It preserves the server-written wording. It makes no model request and
does not infer a winning margin or explain why the game ended as it did.

The archive reads summaries once by game ID after checking eligibility.
A missing or incomplete summary leaves that innings factual only. If the
lookup fails, both score lines and the result remain available. Reloading
can pick up summaries that arrived later.

## Verification

Run `bun test ./tests/unit/match-recap.test.tsx` for absent, partial and
complete coverage, including a tie. The screenshots use a disposable
local game with injected selection IDs passed through the summary writer.

| Width | Light | Dark |
| --- | --- | --- |
| 320 px | [Light](images/recap-320-light.png) | [Dark](images/recap-320-dark.png) |
| 1280 px | [Light](images/recap-1280-light.png) | [Dark](images/recap-1280-dark.png) |

Revert the feature commit to restore the result above the scorecard.
No database or worker changes are needed.
