import { PrismaClient } from "@prisma/client";
import { readConfig } from "../config";

const server = globalThis as typeof globalThis & { krikbuzzDb?: PrismaClient };

// Keep health checks and Next.js builds independent of database availability.
export function getDb() {
  if (!server.krikbuzzDb) {
    const { DATABASE_URL } = readConfig(process.env);
    if (!DATABASE_URL) throw new Error("Missing DATABASE_URL");
    server.krikbuzzDb = new PrismaClient({ datasourceUrl: DATABASE_URL });
  }
  return server.krikbuzzDb;
}
