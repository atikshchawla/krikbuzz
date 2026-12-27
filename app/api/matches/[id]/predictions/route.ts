import { readJson } from "@/lib/server/read-json";
import type { OverPredictionRequest } from "@/lib/contracts";
import { buckets } from "@/lib/predictions";
import { requireUser } from "@/lib/server/auth";
import { getDb } from "@/lib/server/db/client";
import { readPredictions, submitPrediction } from "@/lib/server/predictions";

type Context = RouteContext<"/api/matches/[id]/predictions">;
const headers = { "Cache-Control": "no-store" };

function error(status: number, error: string) {
  return Response.json({ error }, { status, headers });
}

function valid(input: unknown): input is OverPredictionRequest & { gameId?: string } {
  if (!input || typeof input !== "object") return false;
  const { innings, over, bucket, gameId } = input as Record<string, unknown>;
  return (innings === 1 || innings === 2) &&
    typeof over === "number" && Number.isInteger(over) && over >= 1 && over <= 20 &&
    buckets.some((value) => value === bucket) &&
    (gameId === undefined || (typeof gameId === "string" && gameId.length > 0));
}

export async function GET(request: Request, context: Context) {
  const user = await requireUser(request);
  if (user instanceof Response && user.status !== 401) return user;
  const userId = user instanceof Response ? undefined : user.id;
  const { id } = await context.params;
  try {
    const picks = await readPredictions(getDb(), id, userId);
    if (!picks) return error(404, "Match not found.");
    return Response.json({ ...picks, signedIn: Boolean(userId) }, { headers });
  } catch {
    return error(503, "Predictions unavailable.");
  }
}

export async function POST(request: Request, context: Context) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const input = body.value;
  if (!valid(input)) return error(400, "Invalid innings, over or bucket.");
  const { id } = await context.params;
  try {
    const result = await submitPrediction(getDb(), id, user.id, input);
    if (result === "missing") return error(404, "Match not found.");
    if (result === "locked") return error(409, "That over is no longer open.");
    if (result === "duplicate") return error(409, "You already picked this over.");
    return Response.json({ bucket: input.bucket }, { status: 201, headers });
  } catch {
    return error(503, "Predictions unavailable.");
  }
}
