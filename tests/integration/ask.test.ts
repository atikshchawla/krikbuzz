import { afterAll, expect, test } from "bun:test";
import { handleAsk } from "@/lib/server/ask-handler";
import { createGenerator } from "@/lib/server/ai";
import { newSession } from "@/lib/server/auth";
import { seedMatch } from "@/lib/server/db/match";
import { deliver } from "@/lib/server/simulator";
import { testDatabase } from "./database";

const db = testDatabase();
const previous = process.env.SESSION_SECRET;
process.env.SESSION_SECRET = crypto.randomUUID();
afterAll(() => {
  if (previous === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previous;
});

async function fan() {
  const { token, data } = newSession();
  await db.user.create({ data: {
    name: "Fan", email: crypto.randomUUID() + "@example.test", sessions: { create: data },
  } });
  return (body: string) => new Request("http://localhost/api/matches/ask-test/ask", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body,
  });
}

test("a delivery committed while Ask waits for the model cannot change its evidence or answer", async () => {
  const id = "ask-test";
  await seedMatch(db, id);
  await deliver(db, id, "ask", { batRuns: 2 });
  const request = await fan();
  const generate = createGenerator(db, { account: "fixture", token: "fixture" }, async () => {
    await deliver(db, id, "ask", { batRuns: 6 });
    return Response.json({ success: true, result: { response: '{"stat":"topScorer","innings":null}' } });
  });
  const response = await handleAsk(request('{"question":"Who scored the most runs?"}'), id, generate);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ answer: "Ari Shah leads with 2 runs.", sourceSeq: 1 });
  expect(await db.ball.count({ where: { matchId: id } })).toBe(2);
});

test("Ask requires a session, bounds the input and distinguishes an unknown match", async () => {
  const generate = async () => '{"stat":"score","innings":null}';
  const request = await fan();
  const guest = request("{}");
  guest.headers.delete("authorization");
  expect((await handleAsk(guest, "missing", generate)).status).toBe(401);
  for (const body of ["null", "{", "{}", '{"question":0}', '{"question":"  "}',
    JSON.stringify({ question: "x".repeat(281) })]) {
    expect((await handleAsk(request(body), "missing", generate)).status).toBe(400);
  }
  expect((await handleAsk(request('{"question":"Score?"}'), "missing", generate)).status).toBe(404);
});
