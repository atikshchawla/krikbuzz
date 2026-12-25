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
