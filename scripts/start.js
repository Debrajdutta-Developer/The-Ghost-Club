import dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import path from "node:path";
dotenv.config();

function runScript(script) {
  const result = spawnSync(process.execPath, [path.resolve(script)], { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(script + " failed with exit code " + result.status);
}

if (process.env.DB_DRIVER === "postgres") {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for PostgreSQL mode.");
  runScript("scripts/migrate-pg.js");
}

runScript("scripts/seed.js");
await import("../server.js");
