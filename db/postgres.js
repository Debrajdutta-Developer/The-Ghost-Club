import pg from "pg";
import dotenv from "dotenv";
dotenv.config();
const { Pool } = pg;
export const cardDb = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: true },
  max: Number(process.env.PG_POOL_MAX || 5),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 10000
}) : null;
export function requireCardDb(req,res,next) {
  if (!cardDb) return res.status(503).json({error:"Card platform database is not configured",code:"CARD_DATABASE_UNAVAILABLE"});
  next();
}
