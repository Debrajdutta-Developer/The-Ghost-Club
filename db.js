import "./env.js";
import pg from "pg";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required. Set the Neon pooled connection string.");

export const pool = new Pool({
  connectionString,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  keepAlive: true
});
pool.on("error", error => console.error("Unexpected idle PostgreSQL client error:", error.message));

export const query = (text, params = []) => pool.query(text, params);

export async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function audit(client, actor, action, type, id, meta = {}) {
  await client.query(
    "INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata_json) VALUES($1,$2,$3,$4,$5)",
    [actor ?? null, action, type, id ?? null, JSON.stringify(meta)]
  );
}

export async function closeDatabase() { await pool.end(); }
