import type { LoginRequest, SignupRequest } from "@/lib/contracts";

export function parseLogin(input: unknown): LoginRequest | null {
  if (!input || typeof input !== "object" || !("email" in input) || !("password" in input)) return null;
  const { email, password } = input;
  if (typeof email !== "string" || typeof password !== "string") return null;
  const address = email.trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return null;
  if (password.length < 8 || password.length > 128) return null;
  return { email: address, password };
}

export function parseSignup(input: unknown): SignupRequest | null {
  const login = parseLogin(input);
  if (!login || !input || typeof input !== "object" || !("name" in input)) return null;
  const name = typeof input.name === "string" && input.name.trim();
  if (!name || name.length > 80) return null;
  return { ...login, name };
}
