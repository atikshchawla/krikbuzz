import { expect, test } from "bun:test";
import { describeDelivery, writeLines } from "@/lib/server/commentary-lines";

const ordinary = { batRuns: 0, extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 }, wicket: null };
const dot = describeDelivery(ordinary);
const four = describeDelivery({ ...ordinary, batRuns: 4 });

test("Granite boundary lines with trailing spaces are stored in canonical form", async () => {
  const inputs = [0, 1, 2, 4, 6].map((batRuns) => describeDelivery({ ...ordinary, batRuns }));
  const responses = ["No run.", "A single.", "Two runs off the bat.", "Four! ", "Six! "];
  const lines = await writeLines(inputs, async () =>
    JSON.stringify(responses.map((text, i) => ({ id: i + 1, text }))));
  expect([...lines.values()]).toEqual(["No run.", "A single.", "Two runs off the bat.", "Four!", "Six!"]);
});

test("Granite receives complete alternatives and joined synonyms are rejected", async () => {
  const inputs = [0, 1, 2, 4, 6].map((batRuns) => describeDelivery({ ...ordinary, batRuns }));
  const lines = await writeLines(inputs, async ({ prompt }) => {
    const rows: { id: number; alternatives: string[] }[] = JSON.parse(prompt);
    expect(rows[0].alternatives).toContain("No run.");
    expect(rows[3].alternatives).toContain("Four!");
    return JSON.stringify(rows.map(({ id, alternatives }) => ({ id, text: alternatives[0] })));
  });
  expect(lines.size).toBe(5);
  const joined = await writeLines([dot, four], async () => JSON.stringify([
    { id: 1, text: "That’s a dot ball and no run and nothing added." },
    { id: 2, text: "It’s four runs off the bat and four." },
  ]));
  expect(joined.size).toBe(0);
});

test("independent IDs keep valid lines and reject inventions, wrong outcomes and duplicates", async () => {
  for (const text of ["Four for Shah!", "Four off the last ball.", "Six!", "A dot ball.", "4 runs in 2 balls"]) {
    const result = await writeLines([dot, four], async () => JSON.stringify([
      { id: 2, text }, { id: 1, text: "A dot ball." },
    ]));
    expect([...result]).toEqual([[dot.key, "A dot ball."]]);
  }
  expect((await writeLines([four], async () => '[{"id":1,"text":"Four!"},{"id":1,"text":"Four!"}]')).size).toBe(0);
});

test("a no-ball single, wide, leg bye and wicket cannot share an ordinary run line", async () => {
  const inputs = [
    describeDelivery({ ...ordinary, batRuns: 1, extras: { ...ordinary.extras, noBalls: 1 } }),
    describeDelivery({ ...ordinary, extras: { ...ordinary.extras, wides: 1 } }),
    describeDelivery({ ...ordinary, extras: { ...ordinary.extras, legByes: 1 } }),
    describeDelivery({ ...ordinary, wicket: { player: "Dev Rai", kind: "caught" } }),
  ];
  const texts = ["A no-ball and a single off the bat.", "A wide!", "One leg bye.", "Caught!"];
  const lines = await writeLines(inputs, async ({ prompt }) => {
    expect(prompt).not.toContain("Dev Rai");
    return JSON.stringify(texts.map((text, i) => ({ id: i + 1, text })));
  });
  expect([...lines.values()]).toEqual(texts);
});
