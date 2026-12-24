import { authError } from "@/lib/server/auth";
import { beginGoogle, googleConfig } from "@/lib/server/google";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const config = googleConfig();
  if (!config) return authError(404, "Google sign-in is unavailable.");
  return beginGoogle(config, url);
}
