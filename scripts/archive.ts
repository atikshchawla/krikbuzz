import { archiveGame, restoreGame } from "../lib/server/db/archive";
import { getDb } from "../lib/server/db/client";

const [gameId, mode, ...extra] = process.argv.slice(2);
if (!gameId || gameId.startsWith("-") || extra.length || (mode && mode !== "--apply" && mode !== "--restore")) {
  console.error("Usage: bun --no-env-file scripts/archive.ts GAME_ID [--apply | --restore]");
  process.exitCode = 2;
} else {
  const db = getDb();
  try {
    console.log(JSON.stringify(mode === "--restore"
      ? await restoreGame(db, gameId)
      : await archiveGame(db, gameId, mode === "--apply")));
  } catch {
    console.error("Archive operation failed. Verify database state before retrying.");
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
