import "../env.js";
import { query, closeDatabase } from "../db.js";
import { hashPassword } from "../auth.js";

if (process.env.NODE_ENV === "production" && (!process.env.JWT_SECRET || !process.env.ADMIN_PASSWORD || !process.env.ADMIN_EMAIL)) {
  throw new Error("Production requires JWT_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD.");
}
const email = (process.env.ADMIN_EMAIL || "admin@ghostclub.local").toLowerCase();
const password = process.env.ADMIN_PASSWORD || "ChangeThisAdminPassword!";
try {
  const existing = await query("SELECT id FROM users WHERE role='ADMIN' LIMIT 1");
  if (!existing.rowCount) {
    const inserted = await query(
      "INSERT INTO users(role,email,password_hash,full_name,designation) VALUES('ADMIN',$1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id",
      [email, hashPassword(password), "Ghost Club Administrator", "Super Admin"]
    );
    if (!inserted.rowCount) throw new Error("Admin email already exists with a non-admin account.");
    console.log("Admin seeded:", email);
  } else console.log("Admin already exists");
} finally {
  await closeDatabase();
}
