import "dotenv/config";
import { db, closeDatabase } from "../db.js";
import { hashPassword } from "../auth.js";

if(process.env.NODE_ENV==="production"&&(!process.env.JWT_SECRET||!process.env.ADMIN_PASSWORD)){
 throw new Error("Production requires JWT_SECRET and ADMIN_PASSWORD environment variables.");
}
if(!process.env.DATABASE_URL)throw new Error("DATABASE_URL is required for PostgreSQL seed.");

const email=(process.env.ADMIN_EMAIL||"admin@ghostclub.local").toLowerCase();
const password=process.env.ADMIN_PASSWORD||"ChangeThisAdminPassword!";

try{
 const existing=await db.prepare("SELECT id FROM users WHERE role='ADMIN' LIMIT 1").get();
 if(!existing){
  await db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation) VALUES(?,?,?,?,?)").run("ADMIN",email,hashPassword(password),"Ghost Club Administrator","Super Admin");
  console.log("Admin seeded:",email);
 }else console.log("Admin already exists");
}finally{await closeDatabase();}
