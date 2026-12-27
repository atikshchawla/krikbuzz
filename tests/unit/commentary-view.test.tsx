import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DeliveryText } from "@/app/commentary";

const ball = { batRuns: 4, wicket: null, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 } };

test("a factual result carries no AI label until the corresponding line is available", () => {
  const pending = renderToStaticMarkup(<DeliveryText ball={ball} language="en" />);
  expect(pending).toContain("Four!");
  expect(pending).not.toContain("AI");
  const ready = renderToStaticMarkup(<DeliveryText ball={ball} language="en" line="Four runs off the bat." />);
  expect(ready).toContain("Four runs off the bat.");
  expect(ready).toContain("AI");
});

test("a localized line never presents English AI copy or attribution", () => {
  const html = renderToStaticMarkup(<DeliveryText ball={ball} language="hi" line="Four!" />);
  expect(html).toContain('lang="hi"');
  expect(html).toContain("चौका!");
  expect(html).not.toContain("Four!");
  expect(html).not.toContain("AI");
});
