import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { SummaryEvent } from "@/lib/contracts";
import { SummaryList } from "@/app/innings-summaries";

test("current innings precede previous game, duplicate notices collapse and older games disappear", () => {
  const first: SummaryEvent = {
    type: "summary", matchId: "match", gameId: "new", innings: 1,
    highlights: ["Final score: 12/10.", "Legal balls faced: 14.", "Target set: 13."],
  };
  const previous = { ...first, gameId: "old" };
  const html = renderToStaticMarkup(<SummaryList gameId="new" previousGameId="old"
    summaries={[previous, first, first, { ...previous, innings: 2 }, { ...previous, gameId: "older" }]} />);
  expect(html.match(/<li>/g)).toHaveLength(9);
  expect(html.indexOf("1st innings")).toBeLessThan(html.indexOf("2nd innings"));
  expect(html.match(/Previous game/g)).toHaveLength(2);
  expect(html).toContain('aria-live="polite"');
});
