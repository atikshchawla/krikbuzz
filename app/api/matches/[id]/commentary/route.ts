import { readCommentary } from "@/lib/server/commentary";
import { readConfig } from "@/lib/server/config";
import { getDb } from "@/lib/server/db/client";

export async function GET(_request: Request, context: RouteContext<"/api/matches/[id]/commentary">) {
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;
  try {
    const db = getDb();
    if (!await db.match.findUnique({ where: { id }, select: { id: true } })) {
      return Response.json({ error: "Match not found" }, { headers, status: 404 });
    }
    const enabled = Boolean(readConfig(process.env).CLOUDFLARE_ACCOUNT_ID);
    return Response.json({ enabled, lines: await readCommentary(db, id) }, { headers });
  } catch {
    return Response.json({ error: "Commentary unavailable" }, { headers, status: 503 });
  }
}
