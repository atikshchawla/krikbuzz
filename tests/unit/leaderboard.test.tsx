import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Standings } from "@/app/leaderboard";
import { loginPanel } from "@/lib/login-panel";

test("personal rank identifies the signed-in fan even when names match", () => {
  const rows = [
    { userId: "first", name: "Rai", points: 10, rank: 1 },
    { userId: "second", name: "Rai", points: 0, rank: 2 },
  ];
  const html = renderToStaticMarkup(<Standings rows={rows} userId="second" />);
  expect(html).toContain("Your rank");
  expect(html).toContain("#2");
  expect(html).toContain("0 points");
  expect(html.match(/\(you\)/g)).toHaveLength(1);
  expect(html).not.toContain("Sign in");
});

test("guests can read rankings and return to them after signing in", () => {
  const rows = [{ userId: "fan", name: "Dev", points: 3, rank: 1 }];
  const html = renderToStaticMarkup(<Standings rows={rows} userId={null} />);
  expect(html).toContain("Dev");
  expect(html).toContain('href="/login?panel=leaderboard"');
  expect(loginPanel("leaderboard")).toBe("leaderboard");
});

test("before a fan's first result the board shows no invented place", () => {
  const html = renderToStaticMarkup(<Standings rows={[]} userId="fan" />);
  expect(html).toContain("Unranked");
  expect(html).toContain("0 points");
  expect(html).toContain("No results yet");
  expect(html).not.toContain("<table");
});
