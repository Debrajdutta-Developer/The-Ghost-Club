import "dotenv/config";
import { pool, closeDatabase } from "../db.js";
import { testObjectStorage } from "../object-storage.js";
try {
  const result=await pool.query("SELECT 1 AS ok, current_database() AS database");
  console.log("PostgreSQL:",JSON.stringify({ok:result.rows[0]?.ok===1,database:result.rows[0]?.database}));
  const storage=await testObjectStorage();
  console.log("Neon Object Storage:",JSON.stringify(storage));
  console.log("Neon PostgreSQL + Object Storage checks passed.");
} finally {
  await closeDatabase();
}
