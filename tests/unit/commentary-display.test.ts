import { expect, test } from "bun:test";
import { displayCommentary } from "@/lib/commentary-display";

const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
const ball = { batRuns: 4, extras, wicket: null };

test("only English uses the supplied AI line", () => {
  const line = "Four runs off the bat.";
  expect(displayCommentary(ball)).toEqual({ text: "Four!", ai: false });
  expect(displayCommentary(ball, "en", line)).toEqual({ text: line, ai: true });
  expect(displayCommentary(ball, "hi", line)).toEqual({ text: "चौका!", ai: false });
  expect(displayCommentary(ball, "hi-Latn", line)).toEqual({ text: "Chauka!", ai: false });
});

test("dots, running and sixes use only the recorded bat runs", () => {
  for (const [batRuns, hindi, hinglish] of [
    [0, "कोई रन नहीं।", "Koi run nahi."], [1, "एक रन मिला।", "Ek run mila."],
    [2, "दो रन मिले।", "Do run mile."], [3, "तीन रन मिले।", "Teen run mile."],
    [5, "5 रन मिले।", "5 run mile."], [6, "छक्का!", "Chhakka!"],
  ] as const) {
    const delivery = { ...ball, batRuns };
    expect(displayCommentary(delivery, "hi").text).toBe(hindi);
    expect(displayCommentary(delivery, "hi-Latn").text).toBe(hinglish);
  }
  expect(displayCommentary({ ...ball, batRuns: 0 }, "en", " ")).toEqual({ text: "Dot ball", ai: false });
});

test("mixed deliveries account for each run and identify the dismissed player", () => {
  const mixed = { ...ball, extras: { ...extras, noBalls: 1 } };
  expect(displayCommentary(mixed, "hi").text).toBe("नो बॉल पर 1 रन, बल्ले से 4 रन।");
  const out = { ...mixed, batRuns: 0, extras: { ...mixed.extras, legByes: 2 },
    wicket: { player: "Dev", kind: "run out" } };
  expect(displayCommentary(out, "hi-Latn").text).toBe("No ball par 1 run, leg bye se 2 run. Dev run out!");
  expect(displayCommentary(out).text).toBe("1 no-ball, 2 leg byes. Dev run out!");
  expect(displayCommentary({ ...ball, batRuns: 0, extras: { ...extras, wides: 4 } }, "hi").text)
    .toBe("वाइड पर 4 रन।");
  expect(displayCommentary({ ...ball, batRuns: 0, extras: { ...extras, byes: 1 } }, "hi-Latn").text)
    .toBe("Bye se 1 run.");
});

test("known dismissals are localized and unknown reasons stay generic", () => {
  for (const [kind, result] of [["bowled", "बोल्ड"], ["caught", "कैच आउट"], ["lbw", "एलबीडब्ल्यू"],
    ["stumped", "स्टंप आउट"], ["run out", "रन आउट"], ["other", "आउट"]]) {
    expect(displayCommentary({ ...ball, batRuns: 0, wicket: { player: "Ari", kind } }, "hi").text)
      .toBe("Ari " + result + "!");
  }
});
