import { readJson } from "@/lib/server/read-json";
import { hash } from "@node-rs/argon2";
import { Prisma } from "@prisma/client";
import { authError, checkCredentialsRequest, newSession, publicUser, signedIn } from "@/lib/server/auth";
import { parseSignup } from "@/lib/server/credentials";
import { getDb } from "@/lib/server/db/client";

export async function POST(request: Request) {
  const invalid = checkCredentialsRequest(request);
  if (invalid) return invalid;
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const input = parseSignup(body.value);
  if (!input) return authError(400, "Check your name, email and password.");
  try {
    const session = newSession();
    const user = await getDb().user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash: await hash(input.password),
        sessions: { create: session.data },
      },
      select: publicUser,
    });
    return signedIn(session, user);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return authError(409, "This email is already registered. Try signing in.");
    }
    return authError(503, "Signup is temporarily unavailable.");
  }
}
