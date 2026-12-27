import { afterAll, expect, test } from "bun:test";
import { POST as ask } from "@/app/api/matches/[id]/ask/route";
import { POST as predict } from "@/app/api/matches/[id]/predictions/route";
import { newSession } from "@/lib/server/auth";
import { testDatabase } from "./database";

const db = testDatabase();
const previous = process.env.SESSION_SECRET;
process.env.SESSION_SECRET = crypto.randomUUID();
afterAll(() => {
  if (previous === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previous;
});

test("authenticated match writes count UTF-8 bytes before field validation", async () => {
  const { token, data } = newSession();
  await db.user.create({ data: {
    name: "Fan", email: crypto.randomUUID() + "@example.test", sessions: { create: data },
  } });
  for (const handler of [ask, predict]) {
    const request = new Request("http://localhost/api/matches/demo", {
      method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify("é".repeat(4096)),
    });
    const response = await handler(request, { params: Promise.resolve({ id: "demo" }) });
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Request body too large." });
  }
});
