# Match centre review

The scoreboard reads the existing feed. The batting side leads, followed by runs, wickets and overs. During the chase the opponent’s total comes from the first innings card when available. The target and remaining balls use the current score. Unknown teams retain their names without borrowing a crest.

The score stays above mobile panels. At heights up to 540 CSS pixels the page scrolls normally to leave room for controls. Desktop keeps the feed beside the selected panel. Shared Tailwind colors live in the root theme in app/globals.css. Club marks and stadium artwork have their own fixed colors.

## Local evidence

The screenshots show a disposable second innings generated with the T20 reducer. The Foxes are 122/3 after 14.5 overs chasing 167. The preview used mocked connections, account, alerts and auxiliary responses. It shows unavailable AI services. No fixture ships in the app.

| CSS viewport | View |
| --- | --- |
| 320 × 750 | [Scorecard](320.png) |
| 390 × 844 | [Feed](390.png) |
| 1440 × 900 | [Both columns](1440.png) |

For a visual regression check, open a local demo during the chase. At 320px visit each destination, check focus visibility and confirm document width fits. Scroll the scorecard and check the score stays visible. Simulate offline and check for a timestamp, scorecard and hidden online navigation. At desktop width scroll the innings tables and feed independently.

The browser pass covered panel selection with programmatic focus, sticky positioning and a simulated offline event. Real provider sign-in, push delivery, assistive technology, physical devices and offline reload need separate integration checks.
