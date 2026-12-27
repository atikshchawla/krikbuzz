import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatLog } from "@/app/chat-panel";

test("fan names and messages render as text, even when they contain markup", () => {
  const html = renderToStaticMarkup(<ChatLog messages={[{
    id: "a", author: { id: "f", name: "<b>Fan</b>" }, text: "<img src=x>",
    timestamp: "2026-12-25T08:00:00.000Z",
  }]} />);
  expect(html).toContain("&lt;b&gt;Fan&lt;/b&gt;");
  expect(html).toContain("&lt;img src=x&gt;");
});

test("quotes are escaped and reaction buttons announce counts and selection", () => {
  const html = renderToStaticMarkup(<ChatLog messages={[{
    id: "a", author: { id: "f", name: "Fan" }, text: "Yes",
    timestamp: "2026-12-25T08:00:00.000Z", quote: { id: "b", name: "Ali", text: "<six>" },
    reactions: { version: 2, clap: 2, heart: 0, fire: 0 }, mine: "clap",
  }]} onReply={() => {}} onReact={() => {}} />);
  expect(html).toContain("&lt;six&gt;");
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain('aria-label="Clap, 2"');
  expect(html).toContain("Reply");
});
