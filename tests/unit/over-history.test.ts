import { expect, test } from "bun:test";
import { GET } from "@/app/api/matches/[id]/overs/[over]/route";

test("over history validates the selection and reads just one game's over newest first", async () => {
  const server = globalThis as typeof globalThis & { krikbuzzDb?: unknown };
  const previous = server.krikbuzzDb;
  const queries: unknown[] = [];
  server.krikbuzzDb = { ball: { findMany: async (query: unknown) => {
    queries.push(query);
    return [{ timestamp: new Date(0), innings: 2, attempt: 7 }];
  } } };
  const read = (over: string, query = "gameId=one&innings=2") =>
    GET(new Request("http://localhost/api/matches/demo/overs/" + over + "?" + query),
      { params: Promise.resolve({ id: "demo", over }) });
  try {
    for (const over of ["0", "21", "1.5"]) expect((await read(over)).status).toBe(400);
    expect((await read("1", "innings=1")).status).toBe(400);
    expect((await read("1", "gameId=one&innings=3")).status).toBe(400);
    const response = await read("10");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ balls: [{ type: "ball", attempt: 7 }] });
    expect(queries).toEqual([{
      where: { matchId: "demo", gameId: "one", innings: 2, over: 10 },
      orderBy: { seq: "desc" }, omit: { id: true },
    }]);
  } finally {
    server.krikbuzzDb = previous;
  }
});
