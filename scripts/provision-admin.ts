import { hash } from "@node-rs/argon2";
import { parseSignup } from "../lib/server/credentials";
import { getDb } from "../lib/server/db/client";

async function provision() {
  if (process.stdin.isTTY) throw new Error("Expected piped JSON");
  const input = parseSignup(await Bun.stdin.json());
  if (!input) throw new Error("Invalid admin details");

  const db = getDb();
  try {
    // Never promote an existing account whose password someone else may know.
    await db.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await hash(input.password),
        role: "admin",
      },
      select: { id: true },
    });
    console.log("Admin created.");
  } finally {
    await db.$disconnect();
  }
}

provision().catch(() => {
  console.error("Could not create admin. Check the database, input and email availability.");
  process.exitCode = 1;
});
