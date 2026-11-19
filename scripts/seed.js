import dotenv from "dotenv";
import { hashPassword } from "../auth.js";
dotenv.config();

if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || !process.env.ADMIN_PASSWORD)) {
  throw new Error("Production requires JWT_SECRET and ADMIN_PASSWORD environment variables.");
}

const email = (process.env.ADMIN_EMAIL || "admin@ghostclub.local").toLowerCase();
const password = process.env.ADMIN_PASSWORD || "ChangeThisAdminPassword!";
const passwordHash = hashPassword(password);

if (process.env.DB_DRIVER === "postgres") {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for PostgreSQL mode.");
  const { query, close } = await import("../db-pg.js");
  try {
    const existing = await query("SELECT id FROM users WHERE role='ADMIN' LIMIT 1");
    if (!existing.rowCount) {
      await query(
        "INSERT INTO users(role,email,password_hash,full_name,designation) VALUES('ADMIN',$1,$2,$3,$4)",
        [email,passwordHash,"Ghost Club Administrator","Super Admin"]
      );
      console.log("PostgreSQL admin seeded:", email);
    } else {
      console.log("PostgreSQL admin already exists");
    }
  } finally {
    await close();
  }
} else {
  const { db } = await import("../db.js");
  try {
    if (!db.prepare("SELECT id FROM users WHERE role='ADMIN' LIMIT 1").get()) {
      db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation) VALUES('ADMIN',?,?,?,?)")
        .run(email,passwordHash,"Ghost Club Administrator","Super Admin");
      console.log("SQLite admin seeded:", email);
    } else {
      console.log("SQLite admin already exists");
    }
  } finally {
    db.close();
  }
}
