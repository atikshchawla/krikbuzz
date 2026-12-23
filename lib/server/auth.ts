import { createHmac, randomBytes } from "node:crypto";
import type { AuthResponse } from "@/lib/contracts";
import { readConfig } from "./config";

export const publicUser = { id: true, email: true, name: true, role: true } as const;

function digest(token: string) {
  const { SESSION_SECRET } = readConfig(process.env);
  if (!SESSION_SECRET) throw new Error("Missing SESSION_SECRET");
  return createHmac("sha256", SESSION_SECRET).update(token).digest("hex");
}

export function newSession() {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return { token, data: { tokenHash: digest(token), expiresAt } };
}

export function signedIn(token: string, user: AuthResponse["user"]) {
  return Response.json({ token, user } satisfies AuthResponse, {
    headers: { "Cache-Control": "no-store" },
  });
}

export function authError(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}
