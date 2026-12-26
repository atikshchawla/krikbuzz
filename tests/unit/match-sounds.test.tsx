import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createSoundCue, MatchSounds } from "@/app/match-sounds";
import type { BallEvent } from "@/lib/contracts";

test("match sounds start silent with a named toggle before browser APIs are available", () => {
  const html = renderToStaticMarkup(<MatchSounds />);
  const button = html.match(/<button\b.*?<\/button>/)?.[0] ?? "";
  expect(button.replace(/<[^>]+>/g, "")).toBe("Match sounds");
  expect(button).not.toContain("aria-label");
  expect(button).toContain('role="switch"');
  expect(button).toContain('aria-checked="false"');
});

const four: BallEvent = {
  type: "ball", matchId: "demo", gameId: "one", seq: 1, innings: 1,
  over: 1, attempt: 1, striker: "Ari", nonStriker: "Dev", bowler: "Tej",
  timestamp: "2026-01-01T00:00:00Z", batRuns: 4, wicket: null,
  extras: { wides: 0, byes: 0, noBalls: 0, legByes: 0 },
  score: { runs: 4, wickets: 0, legalBalls: 1, target: null },
};

test("only fresh, audible boundaries and wickets produce a tone", () => {
  const cue = createSoundCue();
  expect(cue(four, false)).toBeUndefined();
  expect(cue(four, true)).toBeUndefined();
  expect(cue({ ...four, seq: 2, batRuns: 1 }, true)).toBeUndefined();
  expect(cue({ ...four, seq: 3, batRuns: 0, extras: { ...four.extras, byes: 4 } }, true)).toBeUndefined();
  expect(cue({ ...four, seq: 4 }, true)).toBe("four");
  expect(cue({ ...four, seq: 4 }, true)).toBeUndefined();
  expect(cue({ ...four, seq: 5, batRuns: 6 }, true)).toBe("six");
  expect(cue({ ...four, seq: 6, wicket: { player: "Ari", kind: "caught" } }, true)).toBe("wicket");
  expect(cue({ ...four, seq: 4 }, true)).toBeUndefined();
  expect(cue({ ...four, matchId: "next" }, true)).toBe("four");
});
