import type { BallEvent } from "./contracts";

export type CommentaryLanguage = "en" | "hi" | "hi-Latn";
type Facts = Pick<BallEvent, "batRuns" | "extras" | "wicket">;

export function displayCommentary(ball: Facts, language: CommentaryLanguage = "en", line?: string) {
  if (language === "en" && line?.trim()) return { text: line, ai: true };
  return { text: describe(ball, language), ai: false };
}

function describe({ batRuns, extras, wicket }: Facts, language: CommentaryLanguage) {
  const hi = language === "hi";
  const en = language === "en";
  const { wides, noBalls, byes, legByes } = extras;
  if (wicket || wides || noBalls || byes || legByes) {
    const parts: string[] = [];
    function add(n: number, english: string, hindi: string, hinglish: string, suffix = "") {
      if (!n) return;
      parts.push(en ? n + " " + english + (n === 1 ? "" : "s") + suffix
        : hi ? hindi + " " + n + " रन" : (parts.length ? hinglish.toLowerCase() : hinglish) + " " + n + " run");
    }
    add(wides, "wide", "वाइड पर", "Wide par");
    add(noBalls, "no-ball", "नो बॉल पर", "No ball par");
    add(byes, "bye", "बाई से", "Bye se");
    add(legByes, "leg bye", "लेग बाई से", "Leg bye se");
    add(batRuns, "run", "बल्ले से", "Bat se", " off the bat");
    const runs = parts.length ? parts.join(", ") + (hi ? "।" : ".") : "";
    if (!wicket) return runs;
    const reason = dismissal(wicket.kind, language);
    return [runs, wicket.player, reason + "!"].filter(Boolean).join(" ");
  }
  if (en) return batRuns === 6 ? "Six!" : batRuns === 4 ? "Four!"
    : batRuns === 0 ? "Dot ball" : batRuns === 1 ? "1 run" : batRuns + " runs";
  if (!batRuns) return hi ? "कोई रन नहीं।" : "Koi run nahi.";
  if (batRuns === 1) return hi ? "एक रन मिला।" : "Ek run mila.";
  if (batRuns === 4) return hi ? "चौका!" : "Chauka!";
  if (batRuns === 6) return hi ? "छक्का!" : "Chhakka!";
  const count = batRuns === 2 ? (hi ? "दो" : "Do") : batRuns === 3 ? (hi ? "तीन" : "Teen") : batRuns;
  return count + (hi ? " रन मिले।" : " run mile.");
}

function dismissal(kind: string, language: CommentaryLanguage) {
  const hi = language === "hi";
  switch (kind) {
    case "caught": return hi ? "कैच आउट" : language === "en" ? "caught" : "catch out";
    case "bowled": return hi ? "बोल्ड" : "bowled";
    case "run out": return hi ? "रन आउट" : "run out";
    case "stumped": return hi ? "स्टंप आउट" : "stumped";
    case "lbw": return hi ? "एलबीडब्ल्यू" : "LBW";
    default: return hi ? "आउट" : "out";
  }
}
