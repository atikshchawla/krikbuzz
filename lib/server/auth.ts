import { createHmac, randomBytes } from "node:crypto";
import type { AuthResponse } from "@/lib/contracts";
import { readConfig } from "./config";
import { getDb } from "./db/client";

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

const cookieName = "__Host-krikbuzz";

export function sessionCookie(token: string, expires: Date) {
  return `${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=${expires.toUTCString()}`;
}

export function signedIn(session: ReturnType<typeof newSession>, user: AuthResponse["user"]) {
  return Response.json({ token: session.token, user } satisfies AuthResponse, {
    headers: {
      "Cache-Control": "no-store",
      "Set-Cookie": sessionCookie(session.token, session.data.expiresAt),
    },
  });
}

export function authError(status: number, error: string) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

// The gateway preserves Host but connects to Next over HTTP on a private port.
function sameOrigin(request: Request) {
  const host = request.headers.get("host") ?? new URL(request.url).host;
  const origin = request.headers.get("origin");
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
  return origin === "https://" + host || (local && origin === "http://" + host);
}

export function checkCredentialsRequest(request: Request) {
  const headers = request.headers;
  if ((headers.has("origin") || headers.has("sec-fetch-site") || headers.has("cookie")) && !sameOrigin(request)) {
    return authError(403, "Invalid request origin.");
  }
  if (headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return authError(415, "Expected JSON.");
  }
}

async function authenticate(request: Request) {
  const authorization = request.headers.get("authorization");
  let token: string | undefined;
  if (authorization !== null) {
    token = authorization.match(/^Bearer ([\w-]{43})$/i)?.[1];
  } else {
    const entry = request.headers.get("cookie")?.split(/;\s*/).find((c) => c.startsWith(cookieName + "="));
    token = entry?.slice(cookieName.length + 1);
    if (token && !["GET", "HEAD"].includes(request.method) && !sameOrigin(request)) {
      return authError(403, "Invalid request origin.");
    }
  }
  return lookupSession(token);
}

export async function browserFan(cookies: { get(name: string): { value: string } | undefined }) {
  const session = await lookupSession(cookies.get(cookieName)?.value);
  if (session instanceof Response) return session.status === 401 ? null : undefined;
  const { id, name } = session.user;
  return { id, name };
}

async function lookupSession(token: string | undefined) {
  if (!token) return authError(401, "Sign in to continue.");
  try {
    const session = await getDb().session.findUnique({
      where: { tokenHash: digest(token) },
      select: { id: true, expiresAt: true, revokedAt: true, user: { select: publicUser } },
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      return authError(401, "Sign in to continue.");
    }
    return session;
  } catch {
    return authError(503, "Session verification is temporarily unavailable.");
  }
}

export async function requireUser(request: Request): Promise<AuthResponse["user"] | Response> {
  const session = await authenticate(request);
  return session instanceof Response ? session : session.user;
}

export async function requireAdmin(request: Request): Promise<AuthResponse["user"] | Response> {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  return user.role === "admin" ? user : authError(403, "Admin access required.");
}

export async function logout(request: Request) {
  const session = await authenticate(request);
  if (session instanceof Response) return session;
  try {
    await getDb().session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookie("", new Date(0)) },
    });
  } catch {
    return authError(503, "Sign-out is temporarily unavailable.");
  }
}
