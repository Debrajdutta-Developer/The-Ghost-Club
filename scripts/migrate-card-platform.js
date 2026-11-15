import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import {fileURLToPath} from "node:url";
dotenv.config();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const {Pool}=pg, pool=new Pool({connectionString:process.env.DATABASE_URL,
 ssl:process.env.PGSSLMODE==="disable"?false:{rejectUnauthorized:true},max:2});
const here=path.dirname(fileURLToPath(import.meta.url));
try {
 const sql=await fs.readFile(path.join(here,"../db/migrations/001_card_platform.sql"),"utf8");
 await pool.query("BEGIN"); await pool.query(sql); await pool.query("COMMIT");
 console.log("Card platform PostgreSQL migration applied");
} catch(error) {
 await pool.query("ROLLBACK").catch(()=>{}); console.error(error.message); process.exitCode=1;
} finally { await pool.end(); }
