import { connection } from "next/server";
import type { HealthResponse } from "@/lib/contracts";

export async function GET() {
  await connection();
  return Response.json({ status: "ok" } satisfies HealthResponse, {
    headers: { "Cache-Control": "no-store" },
  });
}
