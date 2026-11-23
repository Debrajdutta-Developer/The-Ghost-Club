import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Set DATABASE_URL_UNPOOLED (preferred) or DATABASE_URL before running migrations.");
}

const { Client } = pg;
const client = new Client({
  connectionString,
  application_name: "the-ghost-club-migrator",
  connectionTimeoutMillis: 15_000,
});

const migrationsDir = path.resolve("migrations");

try {
  await client.connect();
  await client.query("SELECT pg_advisory_lock(hashtext($1))", ["the-ghost-club-schema"]);
  await client.query(`
    CREATE TABLE IF NOT EXISTS ghost_club_schema_migrations (
      migration_id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const files = (await fs.readdir(migrationsDir))
    .filter((name) => /^\\d+_[a-z0-9_-]+\\.sql$/i.test(name))
    .sort();

  for (const file of files) {
    const migrationId = file.replace(/\\.sql$/i, "");
    const existing = await client.query(
      "SELECT migration_id FROM ghost_club_schema_migrations WHERE migration_id = $1",
      [migrationId],
    );
    if (existing.rowCount > 0) {
      console.log(`[migrate] ${migrationId} already applied; no changes made.`);
      continue;
    }

    const sql = await fs.readFile(path.join(migrationsDir, file), "utf8");
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query(
        "INSERT INTO ghost_club_schema_migrations(migration_id) VALUES($1)",
        [migrationId],
      );
      await client.query("COMMIT");
      console.log(`[migrate] Applied ${migrationId} successfully.`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  }
} finally {
  try {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", ["the-ghost-club-schema"]);
  } catch {}
  await client.end().catch(() => {});
}
