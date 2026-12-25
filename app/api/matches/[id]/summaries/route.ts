import { readConfig } from "@/lib/server/config";
import { getDb } from "@/lib/server/db/client";
import { readSummaries } from "@/lib/server/summary";

export async function GET(_request: Request, context: RouteContext<"/api/matches/[id]/summaries">) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  try {
    const data = await readSummaries(getDb(), id);
    if (!data) return Response.json({ error: "Match not found" }, { headers, status: 404 });
    const enabled = Boolean(readConfig(process.env).CLOUDFLARE_ACCOUNT_ID);
    return Response.json({ ...data, enabled }, { headers });
  } catch {
    return Response.json({ error: "Summaries unavailable" }, { headers, status: 503 });
  }
}
