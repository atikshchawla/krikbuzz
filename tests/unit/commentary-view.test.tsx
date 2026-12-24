import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DeliveryText } from "@/app/commentary";

test("a factual result carries no AI label until the corresponding line is available", () => {
  const pending = renderToStaticMarkup(<DeliveryText outcome="Four!" />);
  expect(pending).toContain("Four!");
  expect(pending).not.toContain("AI");
  const ready = renderToStaticMarkup(<DeliveryText outcome="Four!" line="Four runs off the bat." />);
  expect(ready).toContain("Four runs off the bat.");
  expect(ready).toContain("AI");
});
