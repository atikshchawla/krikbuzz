import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { createRemoteJWKSet, EncryptJWT, jwtDecrypt, jwtVerify } from "jose";
import { loginPanel } from "@/lib/login-panel";
import { newSession, sessionCookie } from "./auth";
import { readConfig } from "./config";
import { normalizeEmail } from "./credentials";
import { getDb } from "./db/client";

const cookieName = "__Host-krikbuzz-google";
const lifetime = 600;
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export function googleConfig() {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_REDIRECT_URI: redirectUri, SESSION_SECRET, DATABASE_URL } = readConfig(process.env);
  if (!clientId || !clientSecret || !redirectUri || !SESSION_SECRET || !DATABASE_URL) return null;
  const key = createHash("sha256").update("krikbuzz/google/flow/v1:").update(SESSION_SECRET).digest();
  return { clientId, clientSecret, redirectUri, key };
}

type GoogleConfig = NonNullable<ReturnType<typeof googleConfig>>;

function redirect(location: string, flow = "") {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Set-Cookie": `${cookieName}=${flow}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${flow ? lifetime : 0}`,
    },
  });
}

export async function beginGoogle(config: GoogleConfig, url: URL) {
  const state = randomBytes(32).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const panel = loginPanel(url.searchParams.get("panel"));
  const flow = await new EncryptJWT({ state, nonce, verifier, panel })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(config.clientId)
    .setExpirationTime(`${lifetime}s`)
    .encrypt(config.key);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state, nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params, flow);
}

async function googleProfile(config: GoogleConfig, code: string, verifier: string, nonce: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code, code_verifier: verifier,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    }),
  });
  if (!response.ok) return null;
  const { id_token } = await response.json();
  if (typeof id_token !== "string") return null;
  const { payload } = await jwtVerify(id_token, googleKeys, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: config.clientId,
    requiredClaims: ["exp", "iat", "sub"],
    maxTokenAge: "10m",
    clockTolerance: 5,
  });
  const email = normalizeEmail(payload.email);
  if (
    payload.nonce !== nonce || payload.email_verified !== true || !email ||
    payload.aud !== config.clientId || (payload.azp !== undefined && payload.azp !== config.clientId) ||
    typeof payload.sub !== "string" || !/^[\x21-\x7e]{1,255}$/.test(payload.sub)
  ) return null;
  const name = typeof payload.name === "string" && payload.name.trim().slice(0, 80);
  return { subject: payload.sub, email, name: name || "Cricket fan" };
}

async function googleSession(profile: { subject: string; email: string; name: string }) {
  const db = getDb();
  const session = newSession();
  const identity = { provider: "google", subject: profile.subject };
  const existing = await db.identity.findUnique({
    where: { provider_subject: identity },
    select: { userId: true },
  });
  if (existing) {
    await db.session.create({ data: { ...session.data, userId: existing.userId } });
  } else {
    // A unique email collision must abort the entire nested write, never link by email.
    await db.user.create({
      data: {
        email: profile.email,
        name: profile.name,
        identities: { create: identity },
        sessions: { create: session.data },
      },
      select: { id: true },
    });
  }
  return sessionCookie(session.token, session.data.expiresAt);
}

export async function finishGoogle(config: GoogleConfig, params: URLSearchParams, cookies: string | null) {
  const cookie = cookies?.split(/;\s*/).find(entry => entry.startsWith(cookieName + "="));
  const invalid = () => redirect("/login?google=failed");
  if (!cookie) return invalid();
  const flow = await jwtDecrypt(cookie.slice(cookieName.length + 1), config.key, {
    audience: config.clientId,
    keyManagementAlgorithms: ["dir"],
    contentEncryptionAlgorithms: ["A256GCM"],
    requiredClaims: ["exp", "state", "nonce", "verifier"],
  }).catch(() => null);
  if (!flow || params.getAll("state").length !== 1 || params.get("state") !== flow.payload.state) {
    return invalid();
  }
  const panel = loginPanel(flow.payload.panel);
  const retry = (reason: string) => redirect("/login?google=" + reason + (panel ? "&panel=" + panel : ""));
  if (params.get("error") === "access_denied") return retry("cancelled");
  const code = params.get("code");
  if (params.has("error") || !code || params.getAll("code").length !== 1) return retry("failed");
  const { verifier, nonce } = flow.payload;
  if (typeof verifier !== "string" || typeof nonce !== "string") return invalid();
  try {
    const profile = await googleProfile(config, code, verifier, nonce);
    if (!profile) return retry("failed");
    const result = redirect(panel ? "/?panel=" + panel : "/");
    result.headers.append("Set-Cookie", await googleSession(profile));
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return retry("conflict");
    }
    return retry("failed");
  }
}
