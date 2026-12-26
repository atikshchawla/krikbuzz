import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { metadata } from "@/app/layout";

test("social previews share a static, described 1200 by 630 card", () => {
  expect(new URL(String(metadata.metadataBase)).origin).toBe("https://krikbuzz-48vx.onrender.com");
  const image = { url: "/krikbuzz.png", alt: expect.stringContaining("Krikbuzz Live") };
  expect(metadata.openGraph?.images).toMatchObject([{ ...image, width: 1200, height: 630 }]);
  expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
  expect(metadata.twitter?.images).toEqual(metadata.openGraph?.images);
  const png = readFileSync("public/krikbuzz.png");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});
