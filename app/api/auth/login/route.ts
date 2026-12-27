import { readJson } from "@/lib/server/read-json";
import { hash, verify } from "@node-rs/argon2";
import { authError, checkCredentialsRequest, newSession, publicUser, signedIn } from "@/lib/server/auth";
import { parseLogin } from "@/lib/server/credentials";
import { getDb } from "@/lib/server/db/client";

export async function POST(request: Request) {
  const invalid = checkCredentialsRequest(request);
  if (invalid) return invalid;
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const input = parseLogin(body.value);
  if (!input) return authError(400, "Check your email and password.");
  try {
    const db = getDb();
    const account = await db.user.findUnique({
      where: { email: input.email },
      select: { ...publicUser, passwordHash: true },
    });
    // Do comparable password work for unknown and provider-only accounts.
    if (!account?.passwordHash) {
      await hash(input.password);
      return authError(401, "Incorrect email or password.");
    }
    const { passwordHash, ...user } = account;
    if (!(await verify(passwordHash, input.password))) {
      return authError(401, "Incorrect email or password.");
    }

    const session = newSession();
    await db.session.create({ data: { userId: user.id, ...session.data } });
    return signedIn(session, user);
  } catch {
    return authError(503, "Sign-in is temporarily unavailable.");
  }
}
