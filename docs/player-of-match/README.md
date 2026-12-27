# Player of the Match

The scorecard awards one point per run off the bat and 20 per wicket credited to a bowler. This is a Krikbuzz scoring choice. It gives a two-wicket spell the same weight as 40 runs. For example, four runs and one wicket earn 24 points.

Both teams qualify, regardless of the match result. Everyone tied for the highest positive total shares the award. A game with no positive total has no award.

- Batting runs include runs off the bat on a no-ball. Extras earn nothing.
- Only wickets in the bowling table count. A catch dismissal can earn the bowler a wicket. Run-outs earn nothing. The scorecard has no individual fielding figures.
- There are no bonuses for boundaries, rates, milestones, maidens or winning.
- Each team's batting rows join its bowling rows from the opposite innings by exact player name. Opposing namesakes remain separate. The scorecard cannot distinguish namesakes within a team.

The same component reads the existing archive and live scorecards. It requires a finished first innings, a matching chase target and a second innings that reached the target, lost ten wickets or used 120 legal balls. Starting the next game clears the previous scorecard. No award is stored, so rule changes would also affect older games.

## Visual checks

These captures use synthetic deliveries, server-rendered scorecard markup and production CSS. The keyboard focus shows where to expand the scoring rules.

| Viewport | Light | Dark |
| --- | --- | --- |
| 320 px, shared award | ![Shared award in light mode](320-light.png) | ![Shared award in dark mode](320-dark.png) |
| 1280 px, single winner | ![Single winner in light mode](1280-light.png) | ![Single winner in dark mode](1280-dark.png) |
