import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { z } from "zod";
import { db, transaction, audit } from "./db.js";
import { auth, hashPassword, signToken, verifyPassword } from "./auth.js";
import { hashValue, nowIso, randomCode, safeUser } from "./utils.js";
import { pgAdminLogin, pgUserByTokenUserId } from "./pg-auth.js";
import { createMainClubApplication, createSubClubApplication, listPendingApplications, approveMainClub, rejectApplication, organizationAccess, redeemOwnerInvite, listPendingSubClubApplications, approveSubClub } from "./repositories/pg-organization-repository.js";
import pgRouter from "./routes/pg-router.js";
dotenv.config();

const app=express(), port=Number(process.env.PORT||3000), publicDir=path.resolve("public"), uploadDir=path.resolve(process.env.UPLOAD_DIR||"uploads");
fs.mkdirSync(uploadDir,{recursive:true});
app.use(helmet({
 crossOriginResourcePolicy:{policy:"cross-origin"},
 contentSecurityPolicy:{directives:{
  defaultSrc:["'self'"],scriptSrc:["'self'","'unsafe-inline'"],
  styleSrc:["'self'","'unsafe-inline'","https://fonts.googleapis.com"],
  fontSrc:["'self'","https://fonts.gstatic.com","data:"],
  imgSrc:["'self'","data:","https:"],connectSrc:["'self'","https:"],
  objectSrc:["'none'"],baseUri:["'self'"],frameAncestors:["'self'"]
 }}
}));
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(cors({ origin: process.env.CORS_ORIGIN || true, credentials: false }));
app.use(express.json({limit:"1mb"}));
app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:true,legacyHeaders:false}));
app.use(express.static(publicDir));
app.use(pgRouter);

const upload=multer({dest:uploadDir,limits:{fileSize:5*1024*1024},fileFilter:(_,f,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(f.mimetype))});
const login=z.object({email:z.string().email(),password:z.string().min(8).max(128)});
const invite=z.object({fullName:z.string().min(2).max(100),designation:z.string().min(2).max(100),contact:z.string().min(3).max(120)});
const memberReg=z.object({inviteCode:z.string().min(8),email:z.string().email(),password:z.string().min(8).max(128),phone:z.string().min(5).max(30)});
const branch=z.object({clubName:z.string().min(2).max(100),secretLocation:z.string().min(2).max(180),managerName:z.string().min(2).max(100),managerContact:z.string().min(5).max(30),password:z.string().min(8).max(128)});
const wm=z.object({watermarkId:z.string().min(8).max(40)});
const charge=z.object({watermarkId:z.string(),amount:z.number().int().positive().max(100000),note:z.string().max(200).optional()});

app.get("/api/health",(_,res)=>res.json({ok:true,service:"the-ghost-club",time:nowIso()}));
const pgMode=process.env.DB_DRIVER==="postgres" && Boolean(process.env.DATABASE_URL);

app.post("/api/pg/applications/main",async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 const p=z.object({proposedName:z.string().min(2).max(120),proposedSlug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(80),contactEmail:z.string().email(),contactPhone:z.string().min(5).max(30).optional(),countryCode:z.string().length(2)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid club application"});
 try{const application=await createMainClubApplication(p.data);res.status(201).json({applicationId:application.id,status:application.status,message:"Application submitted for Super Admin approval."});}
 catch(e){res.status(e.code==="SLUG_EXISTS"?409:500).json({error:e.message});}
});

app.post("/api/pg/applications/sub",auth(["ORG_OWNER","ORG_MANAGER"]),(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 const p=z.object({parentOrganizationId:z.coerce.bigint(),proposedName:z.string().min(2).max(120),proposedSlug:z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(3).max(80),contactEmail:z.string().email(),contactPhone:z.string().min(5).max(30).optional(),countryCode:z.string().length(2)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid sub-club application"});
 createSubClubApplication(req.user.sub,p.data.parentOrganizationId,p.data).then(a=>res.status(201).json({applicationId:a.id,status:a.status})).catch(e=>res.status(e.code==="FORBIDDEN"?403:e.code==="SLUG_EXISTS"?409:500).json({error:e.message}));
});


app.get("/api/pg/org/:id/applications",auth(["ORG_OWNER"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 try{res.json({applications:await listPendingSubClubApplications(req.params.id,req.user.sub)});}
 catch(e){res.status(e.code==="FORBIDDEN"?403:500).json({error:e.message});}
});

app.post("/api/pg/org/:id/applications/:applicationId/approve",auth(["ORG_OWNER"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 try{const organization=await approveSubClub(req.params.applicationId,req.params.id,req.user.sub);res.json({organization});}
 catch(e){res.status(e.code==="FORBIDDEN"?403:409).json({error:e.message});}
});

app.post("/api/pg/owner/redeem",async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 const p=z.object({inviteCode:z.string().min(8),password:z.string().min(8).max(128)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invite code and password are required"});
 try{const u=await redeemOwnerInvite(p.data.inviteCode,p.data.password);res.status(201).json({token:signToken(u),user:safeUser(u)});}
 catch(e){res.status(400).json({error:e.message});}
});

app.post("/api/auth/pg-admin-login",async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const result=await pgAdminLogin(p.data.email,p.data.password);
 if(!result)return res.status(401).json({error:"Invalid credentials"});
 res.json(result);
});

app.get("/api/pg/me",auth(["ADMIN","ORG_OWNER","ORG_MANAGER","ORG_STAFF","MEMBER","BRANCH_MANAGER"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 const u=await pgUserByTokenUserId(req.user.sub);u?res.json({user:safeUser(u)}):res.status(404).json({error:"User not found"});
});

app.get("/api/pg/admin/applications",auth(["ADMIN"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 res.json({applications:await listPendingApplications()});
});

app.post("/api/pg/admin/applications/:id/approve",auth(["ADMIN"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 try{const org=await approveMainClub(req.params.id,req.user.sub);res.json({organization:org});}
 catch(e){res.status(409).json({error:e.message});}
});

app.post("/api/pg/admin/applications/:id/reject",auth(["ADMIN"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 try{const result=await rejectApplication(req.params.id,req.user.sub,String(req.body?.note||""));res.json({application:result});}
 catch(e){res.status(409).json({error:e.message});}
});

app.get("/api/pg/org/:id/access",auth(["ADMIN","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]),async(req,res)=>{
 if(!pgMode)return res.status(404).json({error:"PostgreSQL mode is not enabled"});
 if(req.user.role!=="ADMIN" && !(await organizationAccess(req.user.sub,req.params.id)))return res.status(403).json({error:"Organization access denied"});
 res.json({ok:true,organizationId:req.params.id});
});


app.post("/api/auth/admin-login",(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=db.prepare("SELECT * FROM users WHERE email=? AND role='ADMIN'").get(p.data.email.toLowerCase());
 if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 audit(u.id,"LOGIN","USER",u.id);res.json({token:signToken(u),user:safeUser(u)});
});
app.post("/api/auth/member-login",(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=db.prepare("SELECT * FROM users WHERE email=? AND role='MEMBER'").get(p.data.email.toLowerCase());
 if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 transaction(()=>{const fresh=db.prepare("SELECT * FROM users WHERE id=?").get(u.id);if(!fresh.welcome_credited){db.prepare("UPDATE users SET coin_balance=coin_balance+300,welcome_credited=1 WHERE id=?").run(u.id);const bal=fresh.coin_balance+300;db.prepare("INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?)").run(u.id,"WELCOME",300,bal,randomCode("WELCOME"),"300 welcome coins");audit(u.id,"WELCOME_CREDIT","USER",u.id)}});
 const fresh=db.prepare("SELECT * FROM users WHERE id=?").get(u.id);res.json({token:signToken(fresh),user:safeUser(fresh)});
});
app.post("/api/auth/branch-login",(req,res)=>{
 const p=z.object({clubName:z.string(),managerContact:z.string(),password:z.string()}).safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid login format"});
 const b=db.prepare("SELECT * FROM branches WHERE club_name=? AND manager_contact=? AND active=1").get(p.data.clubName,p.data.managerContact);
 if(!b||!verifyPassword(p.data.password,b.credential_hash))return res.status(401).json({error:"Invalid branch credentials"});
 const u=db.prepare("SELECT * FROM users WHERE branch_id=? AND role='BRANCH_MANAGER'").get(b.id);if(!u)return res.status(403).json({error:"Manager account unavailable"});
 res.json({token:signToken(u),user:safeUser(u),branch:{id:b.id,clubName:b.club_name,secretLocation:b.secret_location}});
});
app.post("/api/auth/member-register",(req,res)=>{
 const p=memberReg.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid registration details"});
 const inv=db.prepare("SELECT * FROM invites WHERE code_hash=? AND redeemed_at IS NULL AND expires_at>datetime('now')").get(hashValue(p.data.inviteCode.trim().toUpperCase()));
 if(!inv)return res.status(400).json({error:"Invite code is invalid, expired, or already redeemed"});
 if(db.prepare("SELECT id FROM users WHERE email=?").get(p.data.email.toLowerCase()))return res.status(409).json({error:"Email already registered"});
 const serial="GHOST-"+crypto.randomBytes(4).toString("hex").toUpperCase();let u;
 transaction(()=>{const r=db.prepare("INSERT INTO users(role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash) VALUES('MEMBER',?,?,?,?,?,?,?,?)").run(p.data.email.toLowerCase(),p.data.phone,hashPassword(p.data.password),inv.full_name,inv.designation,serial,inv.watermark_id,hashValue(inv.watermark_id));db.prepare("UPDATE invites SET redeemed_at=datetime('now') WHERE id=?").run(inv.id);u=db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid);audit(null,"INVITE_REDEEMED","INVITE",inv.id,{memberId:u.id})});
 res.status(201).json({token:signToken(u),user:safeUser(u)});
});
app.get("/api/me",auth(["ADMIN","BRANCH_MANAGER","MEMBER"]),(req,res)=>{const u=db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub);u?res.json({user:safeUser(u)}):res.status(404).json({error:"User not found"})});

app.post("/api/admin/invites",auth(["ADMIN"]),(req,res)=>{
 const p=invite.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid invite details"});
 const code=randomCode("INV"),seed=crypto.randomBytes(4).toString("hex").toUpperCase(),watermark="GHOST-WM-"+seed.slice(0,4)+"-"+seed.slice(4,6),expires=new Date(Date.now()+7*86400000).toISOString();
 const r=db.prepare("INSERT INTO invites(code_hash,full_name,designation,contact,watermark_id,expires_at) VALUES(?,?,?,?,?,?)").run(hashValue(code),p.data.fullName,p.data.designation,p.data.contact,watermark,expires);
 audit(req.user.sub,"INVITE_CREATED","INVITE",r.lastInsertRowid);res.status(201).json({inviteCode:code,watermarkId:watermark,expiresAt:expires,fullName:p.data.fullName});
});
app.get("/api/admin/overview",auth(["ADMIN"]),(req,res)=>{
 const stats={members:db.prepare("SELECT COUNT(*) c FROM users WHERE role='MEMBER'").get().c,branches:db.prepare("SELECT COUNT(*) c FROM branches WHERE active=1").get().c,inside:db.prepare("SELECT COUNT(*) c FROM access_logs WHERE exit_at IS NULL").get().c,coins:db.prepare("SELECT COALESCE(SUM(coin_balance),0) c FROM users WHERE role='MEMBER'").get().c};
 const access=db.prepare("SELECT a.*,u.full_name member_name,b.club_name FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id ORDER BY a.id DESC LIMIT 50").all();res.json({stats,access});
});
app.post("/api/admin/branches",auth(["ADMIN"]),(req,res)=>{
 const p=branch.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid branch details"});
 try{const id=transaction(()=>{const r=db.prepare("INSERT INTO branches(club_name,secret_location,manager_name,manager_contact,credential_hash) VALUES(?,?,?,?,?)").run(p.data.clubName,p.data.secretLocation,p.data.managerName,p.data.managerContact,hashPassword(p.data.password));const email="branch-"+r.lastInsertRowid+"@ghostclub.local";db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation,branch_id) VALUES('BRANCH_MANAGER',?,?,?,'Branch Manager',?)").run(email,hashPassword(p.data.password),p.data.managerName,r.lastInsertRowid);audit(req.user.sub,"BRANCH_CREATED","BRANCH",r.lastInsertRowid);return r.lastInsertRowid});res.status(201).json({branchId:id,managerLogin:"branch-"+id+"@ghostclub.local",note:"Use manager contact + password at branch login."})}
 catch(e){res.status(409).json({error:String(e.message).includes("UNIQUE")?"Club name or manager contact already exists":"Branch creation failed"})}
});

app.post("/api/branch/entry",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");if(db.prepare("SELECT id FROM access_logs WHERE member_id=? AND exit_at IS NULL").get(m.id))throw Error("INSIDE");if(m.coin_balance<100)throw Error("LOW");const bal=m.coin_balance-100,ref=randomCode("ENTRY");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"ENTRY",-100,bal,ref,"Club entry");const a=db.prepare("INSERT INTO access_logs(member_id,branch_id,entry_reference) VALUES(?,?,?)").run(m.id,req.user.branchId,ref);audit(req.user.sub,"MEMBER_ENTRY","ACCESS_LOG",a.lastInsertRowid,{memberId:m.id});return{member:safeUser(db.prepare("SELECT * FROM users WHERE id=?").get(m.id)),accessId:a.lastInsertRowid}});res.json(out)}
 catch(e){const map={INVALID:[404,"Watermark not recognized"],INSIDE:[409,"Member is already inside"],LOW:[402,"Member needs at least 100 coins"]};const x=map[e.message]||[500,"Entry transaction failed"];res.status(x[0]).json({error:x[1]})}
});
app.post("/api/branch/exit",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 const a=db.prepare("SELECT a.* FROM access_logs a JOIN users u ON u.id=a.member_id WHERE a.branch_id=? AND u.watermark_id=? AND a.exit_at IS NULL ORDER BY a.id DESC LIMIT 1").get(req.user.branchId,p.data.watermarkId);
 if(!a)return res.status(404).json({error:"No active visit found at this branch"});db.prepare("UPDATE access_logs SET exit_at=datetime('now') WHERE id=?").run(a.id);audit(req.user.sub,"MEMBER_EXIT","ACCESS_LOG",a.id);res.json({message:"Exit recorded",exitAt:nowIso()});
});
app.post("/api/branch/pos",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid POS charge"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");if(m.coin_balance<p.data.amount)throw Error("LOW");const bal=m.coin_balance-p.data.amount,ref=randomCode("POS");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"POS_DEBIT",-p.data.amount,bal,ref,p.data.note||"Club service");audit(req.user.sub,"POS_DEBIT","WALLET",m.id,{amount:p.data.amount,reference:ref});return{balance:bal,reference:ref}});res.json(out)}
 catch(e){res.status(e.message==="INVALID"?404:e.message==="LOW"?402:500).json({error:e.message==="INVALID"?"Watermark not recognized":e.message==="LOW"?"Insufficient coins":"POS transaction failed"})}
});
app.post("/api/branch/cash-topup",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid cash top-up"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");const bal=m.coin_balance+p.data.amount,ref=randomCode("CASH");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"CASH_TOPUP",p.data.amount,bal,ref,p.data.note||"Verified cash desk deposit");audit(req.user.sub,"CASH_TOPUP","WALLET",m.id,{amount:p.data.amount,reference:ref});return{balance:bal,receipt:ref}});res.json(out)}
 catch(e){res.status(e.message==="INVALID"?404:500).json({error:e.message==="INVALID"?"Watermark not recognized":"Cash top-up failed"})}
});
app.get("/api/member/wallet",auth(["MEMBER"]),(req,res)=>{const u=db.prepare("SELECT coin_balance FROM users WHERE id=?").get(req.user.sub);res.json({balance:u.coin_balance,transactions:db.prepare("SELECT * FROM wallet_transactions WHERE member_id=? ORDER BY id DESC LIMIT 100").all(req.user.sub)})});
app.get("/api/member/card",auth(["MEMBER"]),(req,res)=>{const u=db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub);res.json({memberName:u.full_name,designation:u.designation,serialId:u.serial_id,watermarkId:u.watermark_id,coinBalance:u.coin_balance,cardText:"INVITE ONLY · PRIVATE VIP MEMBERSHIP"})});
const paymentIntentSchema=z.object({amount:z.number().int().positive().max(100000),method:z.enum(["UPI","CARD","NETBANKING","USDT"]),idempotencyKey:z.string().min(16).max(100)});
const PAYMENT_HMAC=process.env.PAYMENT_HMAC_SECRET||"dev-only-change-me";
function paymentSignature(body){return crypto.createHmac("sha256",PAYMENT_HMAC).update(body).digest("hex")}
app.post("/api/member/payment-intent",auth(["MEMBER"]),(req,res)=>{
 const p=paymentIntentSchema.safeParse(req.body);if(!p.success)return res.status(400).json({error:"amount, method and a unique idempotencyKey are required"});
 const existing=db.prepare("SELECT reference,status,amount,method FROM payment_intents WHERE idempotency_key=?").get(p.data.idempotencyKey);
 if(existing)return res.status(200).json({...existing,replayed:true});
 const reference=randomCode("PAY");
 db.prepare("INSERT INTO payment_intents(reference,member_id,method,amount,status,idempotency_key) VALUES(?,?,?,?,?,?)").run(reference,req.user.sub,p.data.method,p.data.amount,"PENDING",p.data.idempotencyKey);
 audit(req.user.sub,"PAYMENT_INTENT_CREATED","PAYMENT",null,{reference,...p.data});
 res.status(201).json({reference,status:"PENDING",provider:"ghost-sandbox",message:"Sandbox intent created. Coins credit only after a valid signed confirmation event."});
});
app.post("/api/payments/sandbox/confirm",auth(["ADMIN"]),(req,res)=>{
 if(process.env.NODE_ENV==="production"||process.env.PAYMENT_MODE!=="sandbox")return res.status(404).json({error:"Sandbox disabled"});
 const raw=JSON.stringify(req.body),signature=req.get("X-Ghost-Signature")||"",expected=paymentSignature(raw);
 if(signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.status(401).json({error:"Invalid payment signature"});
 const p=z.object({reference:z.string(),eventId:z.string().min(12),status:z.enum(["CONFIRMED","FAILED"])}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid sandbox event"});
 try{
  const result=transaction(()=>{
   const intent=db.prepare("SELECT * FROM payment_intents WHERE reference=?").get(p.data.reference);
   if(!intent)throw Error("NOT_FOUND");
   if(db.prepare("SELECT id FROM payment_events WHERE event_id=?").get(p.data.eventId))return {replayed:true,status:intent.status,balance:db.prepare("SELECT coin_balance FROM users WHERE id=?").get(intent.member_id).coin_balance};
   db.prepare("INSERT INTO payment_events(intent_id,event_id,event_type,payload_hash,signature_valid) VALUES(?,?,?,?,1)").run(intent.id,p.data.eventId,p.data.status,hashValue(raw));
   if(intent.status!=="PENDING")return {replayed:false,status:intent.status,balance:db.prepare("SELECT coin_balance FROM users WHERE id=?").get(intent.member_id).coin_balance};
   if(p.data.status==="FAILED"){db.prepare("UPDATE payment_intents SET status='FAILED' WHERE id=?").run(intent.id);return {replayed:false,status:"FAILED",balance:db.prepare("SELECT coin_balance FROM users WHERE id=?").get(intent.member_id).coin_balance}}
   const u=db.prepare("SELECT coin_balance FROM users WHERE id=?").get(intent.member_id),bal=u.coin_balance+intent.amount;
   db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,intent.member_id);
   db.prepare("INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?)").run(intent.member_id,"PAYMENT_TOPUP",intent.amount,bal,intent.reference,"Ghost sandbox confirmed payment");
   db.prepare("UPDATE payment_intents SET status='CONFIRMED',confirmed_at=datetime('now') WHERE id=?").run(intent.id);
   audit(req.user.sub,"PAYMENT_CONFIRMED","PAYMENT",intent.id,{reference:intent.reference,eventId:p.data.eventId});
   return {replayed:false,status:"CONFIRMED",balance:bal};
  });
  res.json(result);
 }catch(e){res.status(e.message==="NOT_FOUND"?404:500).json({error:e.message==="NOT_FOUND"?"Payment intent not found":"Payment confirmation failed"})}
});

app.post("/api/assets",auth(["ADMIN","MEMBER"]),upload.single("asset"),(req,res)=>{
 if(!req.file)return res.status(400).json({error:"PNG, JPEG or WebP image required"});
 const ext=req.file.mimetype.split("/")[1].replace("jpeg","jpg"),name=req.user.sub+"-"+Date.now()+"."+ext;
 fs.renameSync(req.file.path,path.join(uploadDir,name));res.status(201).json({url:"/uploads/"+name});
});
app.get("/api/member/assets",auth(["MEMBER","ADMIN"]),(req,res)=>{
 const row=db.prepare("SELECT * FROM asset_preferences WHERE user_id=?").get(req.user.sub);
 res.json(row||{});
});
app.put("/api/member/assets",auth(["MEMBER","ADMIN"]),(req,res)=>{
 const p=z.object({cardTemplateUrl:z.string().max(500).optional(),clubLogoUrl:z.string().max(500).optional(),officialStampUrl:z.string().max(500).optional()}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid asset preferences"});
 db.prepare("INSERT INTO asset_preferences(user_id,card_template_url,club_logo_url,official_stamp_url) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET card_template_url=excluded.card_template_url,club_logo_url=excluded.club_logo_url,official_stamp_url=excluded.official_stamp_url")
   .run(req.user.sub,p.data.cardTemplateUrl||null,p.data.clubLogoUrl||null,p.data.officialStampUrl||null);
 res.json({saved:true});
});
app.use("/uploads",express.static(uploadDir,{maxAge:"1h"}));
app.use((req,res,next)=>{if(req.method==="GET"&&req.accepts("html"))return res.sendFile(path.join(publicDir,"index.html"));next()});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:"Internal server error"})});
app.listen(port,"0.0.0.0",()=>console.log("The Ghost Club listening on port "+port));
