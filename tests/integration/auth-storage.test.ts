import { expect, test } from "bun:test";
import { testDatabase } from "./database";

const db = testDatabase();

test("accounts default to fan and reject duplicate emails, identities and session hashes", async () => {
  const data = { name: "Maya", email: "maya@example.test" };
  const user = await db.user.create({ data });
  expect(user.role).toBe("fan");
  expect(user.passwordHash).toBeNull();
  await expect(Promise.resolve(db.user.create({ data }))).rejects.toMatchObject({ code: "P2002" });

  const identity = { userId: user.id, provider: "google", subject: "test-subject" };
  await db.identity.create({ data: identity });
  await expect(Promise.resolve(db.identity.create({ data: identity }))).rejects.toMatchObject({ code: "P2002" });

  const session = { userId: user.id, tokenHash: "test-digest", expiresAt: new Date() };
  const saved = await db.session.create({ data: session });
  expect(saved.revokedAt).toBeNull();
  await expect(Promise.resolve(db.session.create({ data: session }))).rejects.toMatchObject({ code: "P2002" });
});
