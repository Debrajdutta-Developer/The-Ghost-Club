import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { pool } from "../db-pg.js";
dotenv.config();

const dir=path.resolve("migrations/postgres");
const files=fs.readdirSync(dir).filter(f=>f.endsWith(".sql")).sort();
if(!files.length) throw new Error("No PostgreSQL migrations found.");

await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");

for(const file of files){
  const already=await pool.query("SELECT 1 FROM schema_migrations WHERE filename=$1",[file]);
  if(already.rowCount) continue;
  const sql=fs.readFileSync(path.join(dir,file),"utf8")
      .replace(/^\\s*BEGIN\\s*;\\s*/i, "")
      .replace(/\\s*COMMIT\\s*;\\s*$/i, "");
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations(filename) VALUES($1)",[file]);
    await client.query("COMMIT");
    console.log("Applied",file);
  }catch(error){
    await client.query("ROLLBACK");
    console.error("Migration failed:",file,error.message);
    process.exitCode=1;
    break;
  }finally{
    client.release();
  }
}
await pool.end();
