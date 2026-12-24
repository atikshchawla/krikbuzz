import { createHash, randomBytes } from "node:crypto";
import { EncryptJWT, jwtDecrypt } from "jose";
import { loginPanel } from "@/lib/login-panel";
import { readConfig } from "./config";

const cookieName = "__Host-krikbuzz-google";
const lifetime = 600;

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
  return retry("failed");
}
