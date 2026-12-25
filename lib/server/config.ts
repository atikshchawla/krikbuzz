const pairs = [
  ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"],
  ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"],
] as const;

type Config = {
  PORT: number;
  DATABASE_URL?: string;
  REDIS_URL?: string;
  SESSION_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
} & Partial<Record<(typeof pairs)[number][number], string>>;

export function readConfig(env: Record<string, string | undefined>): Config {
  const port = env.PORT || "3000";
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("Invalid PORT");
  }
  const config: Config = {
    PORT: Number(port),
    DATABASE_URL: env.DATABASE_URL || undefined,
    REDIS_URL: env.REDIS_URL || undefined,
    SESSION_SECRET: env.SESSION_SECRET || undefined,
  };

  if (config.DATABASE_URL) {
    const db = URL.parse(config.DATABASE_URL);
    if (
      !db?.hostname ||
      !["mongodb:", "mongodb+srv:"].includes(db.protocol) ||
      !/^\/[^/]+$/.test(db.pathname)
    ) {
      throw new Error("Invalid DATABASE_URL");
    }
  }
  if (config.REDIS_URL) {
    const redis = URL.parse(config.REDIS_URL);
    const loopback = /^redis:\/\/127\.0\.0\.1:\d+$/.test(config.REDIS_URL);
    if (!redis?.hostname || (redis.protocol !== "rediss:" && !loopback)) {
      throw new Error("Invalid REDIS_URL");
    }
  }
  if (config.SESSION_SECRET && config.SESSION_SECRET.trim().length < 32) {
    throw new Error("Invalid SESSION_SECRET");
  }
  for (const [first, second] of pairs) {
    const a = env[first]?.trim();
    const b = env[second]?.trim();
    if (!a && !b) continue;
    if (!a) throw new Error(`Missing ${first}`);
    if (!b) throw new Error(`Missing ${second}`);
    config[first] = a;
    config[second] = b;
  }
  const redirect = env.GOOGLE_REDIRECT_URI?.trim();
  if (config.GOOGLE_CLIENT_ID || redirect) {
    if (!config.GOOGLE_CLIENT_ID) throw new Error("Missing GOOGLE_CLIENT_ID");
    if (!redirect) throw new Error("Missing GOOGLE_REDIRECT_URI");
    const url = URL.parse(redirect);
    if (
      !url ||
      (redirect !== url.origin + "/api/auth/callback/google" &&
        redirect !== url.origin + "/api/auth/google/callback") ||
      !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost"))
    ) {
      throw new Error("Invalid GOOGLE_REDIRECT_URI");
    }
    config.GOOGLE_REDIRECT_URI = redirect;
  }
  return config;
}
