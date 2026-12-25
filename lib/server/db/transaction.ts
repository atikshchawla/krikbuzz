import { Prisma, type PrismaClient } from "@prisma/client";

export async function writeTransaction<T>(
  db: PrismaClient,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(action);
    } catch (error) {
      if (
        attempt >= 3 ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034"
      ) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}

// Prisma's model updates can read IDs before updating and fetch rows again
// afterwards. Use the matched count from MongoDB in the same transaction.
export async function update(
  tx: Prisma.TransactionClient,
  collection: "Match" | "Over" | "Game" | "Standing" | "Prediction",
  updates: MongoUpdate[],
) {
  const reply = await tx.$runCommandRaw({ update: collection, updates, ordered: true });
  // MongoDB can acknowledge the command while rejecting an individual write.
  if (reply.ok !== 1 || reply.writeErrors || reply.writeConcernError || typeof reply.n !== "number") {
    throw new Error("Failed update on " + collection);
  }
  return reply.n;
}

export type MongoUpdate = {
  q: Prisma.InputJsonObject;
  u: Prisma.InputJsonObject;
  multi?: boolean;
  upsert?: boolean;
};
