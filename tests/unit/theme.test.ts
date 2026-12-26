import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { chooseTheme, themeScript } from "@/lib/theme";

function firstPaint(script: string, value: string | null) {
  const dataset = {};
  runInNewContext(script, {
    document: { documentElement: { dataset } },
    localStorage: { getItem(key: string) {
      if (value === null) throw new Error("Storage denied");
      return key === "krikbuzz-theme" ? value : null;
    } },
  });
  return dataset;
}

test("first paint honors only explicit palettes and otherwise follows the device", () => {
  expect(firstPaint(themeScript, "dark")).toEqual({ theme: "dark" });
  expect(firstPaint(themeScript, "light")).toEqual({ theme: "light" });
  for (const value of ["system", "unknown", null]) {
    expect(firstPaint(themeScript, value)).toEqual({});
  }
});

test("a blocked storage write still switches this page and can return to system", () => {
  const dataset: DOMStringMap = {};
  const browser = {
    document: { documentElement: { dataset } },
    get localStorage(): Storage { throw new Error("Denied"); },
  };
  chooseTheme("dark", browser);
  expect(dataset.theme).toBe("dark");
  chooseTheme("system", browser);
  expect(dataset.theme).toBeUndefined();
});

test("the self-contained offline scorecard restores the same preference before rendering", () => {
  const html = readFileSync("public/offline.html", "utf8");
  const script = html.split("<style>")[0].match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
  expect(firstPaint(script, "dark")).toEqual({ theme: "dark" });
  expect(firstPaint(script, "light")).toEqual({ theme: "light" });
  expect(firstPaint(script, null)).toEqual({});
});
