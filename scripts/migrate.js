import "../env.js";
import fs from "node:fs/promises";
import pg from "pg";
const { Pool } = pg;
const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL_UNPOOLED (preferred) or DATABASE_URL.");
const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 15000 });
try {
 await pool.query("CREATE TABLE IF NOT EXISTS ghost_club_schema_migrations(version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
 const version = "001_initial";
 const found = await pool.query("SELECT version FROM ghost_club_schema_migrations WHERE version=$1", [version]);
 if (found.rowCount) console.log("Migration already applied:", version);
 else {
  const sql = await fs.readFile(new URL("../migrations/001_initial.sql", import.meta.url), "utf8");
  const client = await pool.connect();
  try { await client.query("BEGIN"); await client.query(sql); await client.query("INSERT INTO ghost_club_schema_migrations(version) VALUES($1)", [version]); await client.query("COMMIT"); console.log("Migration applied:", version); }
  catch (e) { await client.query("ROLLBACK"); throw e; } finally { client.release(); }
 }
 const result = await pool.query("SELECT current_database() AS database, NOW() AS checked_at");
 console.log("Neon PostgreSQL:", JSON.stringify(result.rows[0]));
} finally { await pool.end(); }
