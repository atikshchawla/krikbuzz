import { authError } from "@/lib/server/auth";
import { finishGoogle, googleConfig } from "@/lib/server/google";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const config = googleConfig();
  if (!config) return authError(404, "Google sign-in is unavailable.");
  return finishGoogle(config, params, request.headers.get("cookie"));
}
