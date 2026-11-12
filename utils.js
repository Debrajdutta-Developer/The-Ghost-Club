import crypto from "node:crypto";
export function randomCode(prefix="GHOST"){return prefix+"-"+crypto.randomBytes(5).toString("hex").toUpperCase();}
export function hashValue(value){return crypto.createHmac("sha256",process.env.JWT_SECRET||"development-secret").update(value).digest("hex");}
export function watermarkFor(memberId,serialId){const raw=crypto.createHmac("sha256",process.env.JWT_SECRET||"development-secret").update(memberId+":"+serialId).digest("hex").toUpperCase();return "GHOST-WM-"+raw.slice(0,4)+"-"+raw.slice(4,6);}
export function nowIso(){return new Date().toISOString();}
export function safeUser(r){return r?{id:r.id,role:r.role,email:r.email,phone:r.phone,fullName:r.full_name,designation:r.designation,serialId:r.serial_id,watermarkId:r.watermark_id,coinBalance:r.coin_balance,branchId:r.branch_id,createdAt:r.created_at}:null;}
