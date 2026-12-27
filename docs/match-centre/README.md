# Match centre review

The scoreboard reads the existing feed. The batting side leads, followed by runs, wickets and overs. During the chase the opponent’s total comes from the first innings card when available. The target and remaining balls use the current score. Unknown teams retain their names without borrowing a crest.

The score stays above mobile panels. At heights up to 540 CSS pixels the page scrolls normally to leave room for controls. Desktop keeps the feed beside the selected panel. Shared Tailwind colors live in the root theme in app/globals.css. Club marks and stadium artwork have their own fixed colors.

## Match centre layout review

The mobile navigation sits above the score. Predict and Ranks lead to predictions and the leaderboard. The sliders button opens Match tools for sounds, wicket alerts, history and available innings summaries. Closing the dialog keeps the sound switch mounted. Desktop keeps the selected panel beside the feed with a single document scroll.

The default feed puts the newest delivery directly below the over. Choosing a specific over or delivery filter shows only matching deliveries. Return to Latest and All to restore the leading delivery.

### Before and after

These captures use the same disposable first innings at 96/3 after 12.4 overs. The T20 reducer produced the deliveries. The browser used a local guest session, a simulated match socket and fixture commentary. Both layouts show Mumbai and Chennai with the Simulated T20 label from #52.

| Viewport | Light | Dark |
| --- | --- | --- |
| 320 × 844 | [Before](layout/before320light.png) / [After](layout/after320light.png) | [Before](layout/before320dark.png) / [After](layout/after320dark.png) |
| 390 × 844 | [Before](layout/before390light.png) / [After](layout/after390light.png) | [Before](layout/before390dark.png) / [After](layout/after390dark.png) |
| 1440 × 1000 | [Before](layout/before1440light.png) / [After](layout/after1440light.png) | [Before](layout/before1440dark.png) / [After](layout/after1440dark.png) |

Chrome reported no document overflow or axe-core violations on the six redesigned default views. Keyboard checks covered every visible panel link at each width, browser Back, opening Match tools, switching sounds with Space, Escape focus return and reopening with sounds enabled. Simulated offline and online events restored the connection. The fixture observed one concurrent match socket and no new connection on panel changes.

## Original chase fixture

The screenshots show a disposable second innings generated with the T20 reducer. The Foxes are 122/3 after 14.5 overs chasing 167. The preview used mocked connections, account, alerts and auxiliary responses. It shows unavailable AI services. No fixture ships in the app.

| CSS viewport | View |
| --- | --- |
| 320 × 750 | [Scorecard](320.png) |
| 390 × 844 | [Feed](390.png) |
| 1440 × 900 | [Both columns](1440.png) |

For a visual regression check, open a local demo during the chase. At 320px visit each destination, check focus visibility and confirm document width fits. Scroll the scorecard and check the score stays visible. Simulate offline and check for a timestamp, scorecard and hidden online navigation. At desktop width use the document scroll for the innings tables and feed.

The browser pass covered panel selection with programmatic focus, sticky positioning and a simulated offline event. Real provider sign-in, push delivery, assistive technology, physical devices and offline reload need separate integration checks.
