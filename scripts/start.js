import dotenv from "dotenv";
dotenv.config();

if (process.env.DB_DRIVER === "postgres") {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for PostgreSQL mode.");
  await import("./migrate-pg.js");
}

await import("./seed.js");
await import("../server.js");
