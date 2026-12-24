import type { LoginRequest, SignupRequest } from "@/lib/contracts";

export function normalizeEmail(email: unknown) {
  if (typeof email !== "string") return null;
  const address = email.trim().toLowerCase();
  return address.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : null;
}

export function parseLogin(input: unknown): LoginRequest | null {
  if (!input || typeof input !== "object" || !("email" in input) || !("password" in input)) return null;
  const { email, password } = input;
  const address = normalizeEmail(email);
  if (!address || typeof password !== "string") return null;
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
