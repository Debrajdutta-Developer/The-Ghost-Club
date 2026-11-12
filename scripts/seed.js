import dotenv from "dotenv";import {db} from "../db.js";import {hashPassword} from "../auth.js";dotenv.config();
const email=(process.env.ADMIN_EMAIL||"admin@ghostclub.local").toLowerCase(),password=process.env.ADMIN_PASSWORD||"ChangeThisAdminPassword!";
if(!db.prepare("SELECT id FROM users WHERE role='ADMIN' LIMIT 1").get()){db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation) VALUES('ADMIN',?,?,?,?)").run(email,hashPassword(password),"Ghost Club Administrator","Super Admin");console.log("Admin seeded:",email)}else console.log("Admin already exists");
db.close();
