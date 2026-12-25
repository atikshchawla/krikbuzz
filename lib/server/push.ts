import { createECDH } from "node:crypto";

function canonicalKey(value: unknown, bytes: number): value is string {
  if (typeof value !== "string" || value.length !== Math.ceil(bytes * 4 / 3)) return false;
  const decoded = Buffer.from(value, "base64url");
  return decoded.length === bytes && decoded.toString("base64url") === value;
}

export function vapidDetails(env: Record<string, string | undefined> = process.env) {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const subject = env.RENDER_EXTERNAL_URL?.trim();
  if (!subject || !canonicalKey(publicKey, 65) || !canonicalKey(privateKey, 32)) return;
  const url = URL.parse(subject);
  if (url?.protocol !== "https:" || (subject !== url.origin && subject !== url.origin + "/")) return;
  try {
    const key = createECDH("prime256v1");
    key.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (key.getPublicKey().toString("base64url") === publicKey) return { publicKey, privateKey, subject };
  } catch {
    return;
  }
}

export function parseSubscription(value: unknown) {
  if (!value || typeof value !== "object" || !("endpoint" in value) || !("keys" in value)) return null;
  const { endpoint, keys } = value;
  if (typeof endpoint !== "string" || endpoint.length > 2048) return null;
  const url = URL.parse(endpoint);
  if (!url || url.href !== endpoint || url.protocol !== "https:" || url.port ||
      url.username || url.password || endpoint.includes("#")) return null;
  const trusted =
    (url.hostname === "fcm.googleapis.com" && /^\/fcm\/send\/.+/.test(url.pathname)) ||
    (url.hostname === "updates.push.services.mozilla.com" && /^\/wpush\/v[12]\/.+/.test(url.pathname)) ||
    (url.hostname === "web.push.apple.com" && url.pathname.length > 1) ||
    (/^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) && url.pathname === "/w/" && url.search);
  if (!trusted || !keys || typeof keys !== "object" || !("p256dh" in keys) || !("auth" in keys)) return null;
  const { p256dh, auth } = keys;
  if (!canonicalKey(auth, 16) || !canonicalKey(p256dh, 65)) return null;
  try {
    const point = Buffer.from(p256dh, "base64url");
    if (point[0] !== 4) return null;
    const key = createECDH("prime256v1");
    key.generateKeys();
    key.computeSecret(point);
    return { endpoint, p256dh, auth };
  } catch {
    return null;
  }
}
