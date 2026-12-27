# Commentary languages

Choose English, हिन्दी or Hinglish beside the over picker. The latest delivery and all visible rows change together. The over and filters stay selected. Names retain their original spelling. Scores, marker codes and navigation stay unchanged.

The server renders English. After hydration the feed reads `krikbuzz.commentaryLanguage` from local storage. Missing or invalid values use English. When storage is blocked, the choice lasts for the current page.

## Reusing the text

Call `displayCommentary(ball, language, line)` from [the display helper](../../lib/commentary-display.ts). Pass `en`, `hi` or `hi-Latn` and optionally the existing English line for this ball sequence. The result contains `text` for display or speech and `ai` for attribution. The caller supplies the matchup and running score separately.

Only English can show a saved [AI line](../ball-commentary.md) or AI availability message. Switching languages leaves the existing history request and live subscription alone. Local phrases use the recorded bat runs, extras and dismissal. For example, a no-ball and four off the bat produce “नो बॉल पर 1 रन, बल्ले से 4 रन।” The five runs are already included in the ball’s score. Unknown dismissal kinds use a generic out.

## Local evidence

A disposable Chrome fixture rendered the feed with seven attempts from the T20 reducer and a mocked commentary response. Both widths used the same innings, ending at 15/1. The desktop column is 760 CSS pixels wide.

| Viewport | Light | Dark |
| --- | --- | --- |
| 320 × 800 | [Hindi](320-light.png) | [Hinglish](320-dark.png) |
| 1440 × 900 | [Hinglish](1440-light.png) | [Hindi](1440-dark.png) |

Checked keyboard selection, horizontal overflow, a pinned over with the wickets filter, English AI restoration, unavailable status, reload and blocked storage. Language changes made no additional commentary requests. The fixture used no hosted match or model.
