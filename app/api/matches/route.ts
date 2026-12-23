import { connection } from "next/server";
import type { MatchesResponse } from "@/lib/contracts";
import { getDb } from "@/lib/server/db/client";
import { readMatch } from "@/lib/server/db/match";

export async function GET() {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  try {
    const db = getDb();
    const ids = await db.match.findMany({ select: { id: true }, orderBy: { id: "asc" } });
    const matches = await Promise.all(ids.map(async ({ id }) => (await readMatch(db, id)).snapshot));
    return Response.json({ matches } satisfies MatchesResponse, { headers });
  } catch {
    return Response.json({ error: "Matches unavailable" }, { status: 503, headers });
  }
}
