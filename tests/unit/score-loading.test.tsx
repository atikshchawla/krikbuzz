import { test, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ScoreLoading } from "@/app/score-loading";

test("the loading scoreboard announces one status and hides decorative placeholders", () => {
  const html = renderToStaticMarkup(<ScoreLoading />);
  expect(html.match(/role="status"/g)).toHaveLength(1);
  expect(html).toContain('aria-hidden="true"');
  expect(html.replace(/<[^>]+>/g, "")).toBe("Loading the live score…");
});
