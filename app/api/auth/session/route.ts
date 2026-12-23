import { requireUser } from "@/lib/server/auth";

export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  return Response.json({ user }, { headers: { "Cache-Control": "no-store" } });
}
