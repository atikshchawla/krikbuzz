# Over by over

Open Scorecard and expand **Over by over** after the first delivery. Choose Score or Run rate. Drag the slider or focus it and use the arrow keys to inspect an over. **Show latest** resumes tracking the batting side. A new game clears the selection.

The solid line represents the first innings and the dashed line represents the chase. The horizontal axis is the over number. Each point uses the last available delivery in that over. Check the Overs column for the exact legal-ball count when comparing a partial over with a completed one. A team that never reached the selected over has no point there.

The table shows runs added in the over, cumulative runs and wickets, and cumulative runs per six legal balls. The rate is zero until a legal delivery. A wide opening over 2 adds to that over even while the displayed overs remain 1.0.

The initial feed replays the current game's history before trimming the visible feed. Each delivery replaces one score snapshot in a maximum of 20 slots per innings. The chart reads those slots locally. The offline summary format is unchanged.

## Verification

Run `bun test tests/unit/match-analytics.test.tsx tests/unit/live-feed.test.ts tests/unit/scorecard.test.tsx tests/unit/offline.test.ts`.

The [320px dark](images/analytics-320.png) and [1280px light](images/analytics-1280.png) captures show the Scorecard component with disposable data. In over 8, Harbour Hawks finished at 64/1 and Summit Foxes reached 48/1 after five legal balls. Inspect over 20 to check the missing chase value, then return to the latest over.

## Match timeline

Expand **Match timeline** in a live or archived scorecard. Use the dropdown to jump to a key delivery or step through with **Previous** and **Next**. Selecting an earlier moment keeps it in view as play continues. **Latest** follows new moments again. A new game resets the selection.

The timeline includes the opening delivery, fours and sixes off the bat, wickets, each team fifty, the innings break, the start of the chase and the final delivery. When events coincide they share one entry. The score is the total immediately after that attempt. Wides and no-balls count as attempts within the over but do not advance the legal-ball count.

The scorecard records these moments during replay and live updates. Archive reconstruction uses the same calculation even with an empty recent feed. The offline summary and downloaded score image are unchanged.

### Local examples

- At 320px the selected wicket stays at 5/1 after a later six arrives. See [light](images/timeline-320-light.png) and [dark](images/timeline-320-dark.png).
- At 1280px a completed fixture shows a four off a no-ball. Over 2, attempt 3 leaves the chase at 15/1 after 1.2 overs. See [light](images/timeline-1280-light.png) and [dark](images/timeline-1280-dark.png).
