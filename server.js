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

const upload=multer({dest:uploadDir,limits:{fileSize:5*1024*1024},fileFilter:(_,f,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(f.mimetype))});
const login=z.object({email:z.string().email(),password:z.string().min(8).max(128)});
const invite=z.object({fullName:z.string().min(2).max(100),designation:z.string().min(2).max(100),contact:z.string().min(3).max(120)});
const memberReg=z.object({inviteCode:z.string().min(8),email:z.string().email(),password:z.string().min(8).max(128),phone:z.string().min(5).max(30)});
const branch=z.object({clubName:z.string().min(2).max(100),secretLocation:z.string().min(2).max(180),managerName:z.string().min(2).max(100),managerContact:z.string().min(5).max(30),password:z.string().min(8).max(128)});
const wm=z.object({watermarkId:z.string().min(8).max(40)});
const charge=z.object({watermarkId:z.string(),amount:z.number().int().positive().max(100000),note:z.string().max(200).optional()});

app.get("/api/health",(_,res)=>res.json({ok:true,service:"the-ghost-club",time:nowIso()}));

app.post("/api/auth/admin-login",(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=db.prepare("SELECT * FROM users WHERE email=? AND role='ADMIN' AND status='ACTIVE'").get(p.data.email.toLowerCase());
 if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 audit(u.id,"LOGIN","USER",u.id);res.json({token:signToken(u),user:safeUser(u)});
});
app.post("/api/auth/member-login",(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=db.prepare("SELECT * FROM users WHERE email=? AND role='MEMBER' AND status='ACTIVE'").get(p.data.email.toLowerCase());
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
 const stats={
  members:db.prepare("SELECT COUNT(*) c FROM users WHERE role='MEMBER'").get().c,
  branches:db.prepare("SELECT COUNT(*) c FROM branches WHERE active=1").get().c,
  inside:db.prepare("SELECT COUNT(*) c FROM access_logs WHERE exit_at IS NULL").get().c,
  coins:db.prepare("SELECT COALESCE(SUM(coin_balance),0) c FROM users WHERE role='MEMBER'").get().c
 };
 const access=db.prepare("SELECT a.*,u.full_name member_name,b.club_name FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id ORDER BY a.id DESC LIMIT 50").all();
 res.json({stats,access});
});
app.get("/api/admin/dashboard",auth(["ADMIN"]),(req,res)=>{
 const stats={
  members:db.prepare("SELECT COUNT(*) c FROM users WHERE role='MEMBER'").get().c,
  activeMembers:db.prepare("SELECT COUNT(*) c FROM users WHERE role='MEMBER' AND coin_balance>=0").get().c,
  branches:db.prepare("SELECT COUNT(*) c FROM branches WHERE active=1").get().c,
  inside:db.prepare("SELECT COUNT(*) c FROM access_logs WHERE exit_at IS NULL").get().c,
  coins:db.prepare("SELECT COALESCE(SUM(coin_balance),0) c FROM users WHERE role='MEMBER'").get().c,
  pendingInvites:db.prepare("SELECT COUNT(*) c FROM invites WHERE redeemed_at IS NULL AND datetime(expires_at)>datetime('now')").get().c,
  paymentPending:db.prepare("SELECT COUNT(*) c FROM payment_intents WHERE status='PENDING'").get().c,
  paymentVolume:db.prepare("SELECT COALESCE(SUM(CASE WHEN status='CONFIRMED' THEN amount ELSE 0 END),0) c FROM payment_intents").get().c
 };
 const daily=db.prepare(`
  SELECT date(created_at) day,
   COALESCE(SUM(CASE WHEN amount>0 THEN amount ELSE 0 END),0) credits,
   COALESCE(SUM(CASE WHEN amount<0 THEN -amount ELSE 0 END),0) debits,
   COUNT(*) transactions
  FROM wallet_transactions
  WHERE datetime(created_at)>=datetime('now','-13 days')
  GROUP BY date(created_at) ORDER BY day
 `).all();
 const branches=db.prepare(`
  SELECT b.id,b.club_name,b.manager_name,b.active,
   (SELECT COUNT(*) FROM users u WHERE u.branch_id=b.id AND u.role='BRANCH_MANAGER') managers,
   (SELECT COUNT(*) FROM access_logs a WHERE a.branch_id=b.id AND date(a.entry_at)=date('now')) todayEntries,
   (SELECT COUNT(*) FROM access_logs a WHERE a.branch_id=b.id AND a.exit_at IS NULL) inside
  FROM branches b ORDER BY todayEntries DESC,b.id DESC
 `).all();
 const members=db.prepare(`
  SELECT u.id,u.full_name,u.designation,u.serial_id,u.watermark_id,u.coin_balance,u.status,u.created_at,
   (SELECT COUNT(*) FROM access_logs a WHERE a.member_id=u.id) visits
  FROM users u WHERE u.role='MEMBER' ORDER BY u.created_at DESC LIMIT 30
 `).all();
 const payments=db.prepare(`
  SELECT p.reference,p.amount,p.method,p.status,p.provider,p.created_at,u.full_name
  FROM payment_intents p JOIN users u ON u.id=p.member_id
  ORDER BY p.id DESC LIMIT 25
 `).all();
 const audit=db.prepare(`
  SELECT a.action,a.entity_type,a.entity_id,a.created_at,
   COALESCE(u.full_name,u.email,'SYSTEM') actor
  FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id
  ORDER BY a.id DESC LIMIT 30
 `).all();
 const access=db.prepare(`
  SELECT a.id,a.entry_at,a.exit_at,u.full_name member_name,b.club_name,
   CASE WHEN a.exit_at IS NULL THEN 'INSIDE' ELSE 'EXITED' END status
  FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id
  ORDER BY a.id DESC LIMIT 50
 `).all();
 res.json({stats,daily,branches,members,payments,audit,access});
});
app.post("/api/admin/members/:id/status",auth(["ADMIN"]),(req,res)=>{
 const p=z.object({status:z.enum(["ACTIVE","SUSPENDED"]),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Status and reason are required"});
 const u=db.prepare("SELECT id,full_name,status FROM users WHERE id=? AND role='MEMBER'").get(req.params.id);
 if(!u)return res.status(404).json({error:"Member not found"});
 db.prepare("UPDATE users SET status=? WHERE id=?").run(p.data.status,u.id);
 audit(req.user.sub,p.data.status==="SUSPENDED"?"MEMBER_SUSPENDED":"MEMBER_REACTIVATED","USER",u.id,{reason:p.data.reason});
 res.json({ok:true,status:p.data.status});
});
app.post("/api/admin/members/:id/coin-adjustment",auth(["ADMIN"]),(req,res)=>{
 const p=z.object({amount:z.number().int().refine(v=>v!==0),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"A non-zero coin amount and reason are required"});
 try{
  const out=transaction(()=>{
   const u=db.prepare("SELECT id,full_name,coin_balance FROM users WHERE id=? AND role='MEMBER'").get(req.params.id);
   if(!u)throw Error("NOT_FOUND");
   const next=u.coin_balance+p.data.amount;if(next<0)throw Error("NEGATIVE");
   const ref=randomCode("ADJ");
   db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(next,u.id);
   db.prepare("INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?)").run(u.id,"REVERSAL",p.data.amount,next,ref,"Admin adjustment: "+p.data.reason);
   audit(req.user.sub,"COIN_ADJUSTMENT","WALLET",u.id,{amount:p.data.amount,reason:p.data.reason,reference:ref,balanceAfter:next});
   return {balance:next,reference:ref};
  });
  res.json(out);
 }catch(e){res.status(e.message==="NOT_FOUND"?404:e.message==="NEGATIVE"?400:500).json({error:e.message==="NOT_FOUND"?"Member not found":e.message==="NEGATIVE"?"Adjustment would make balance negative":"Coin adjustment failed"})}
});
app.post("/api/admin/branches/:id/status",auth(["ADMIN"]),(req,res)=>{
 const p=z.object({active:z.boolean(),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Active status and reason are required"});
 const b=db.prepare("SELECT id,club_name,active FROM branches WHERE id=?").get(req.params.id);
 if(!b)return res.status(404).json({error:"Club not found"});
 db.prepare("UPDATE branches SET active=? WHERE id=?").run(p.data.active?1:0,b.id);
 audit(req.user.sub,p.data.active?"CLUB_REACTIVATED":"CLUB_SUSPENDED","BRANCH",b.id,{reason:p.data.reason});
 res.json({ok:true,active:Boolean(p.data.active)});
});
app.post("/api/admin/branches",auth(["ADMIN"]),(req,res)=>{
 const p=branch.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid branch details"});
 try{const id=transaction(()=>{const r=db.prepare("INSERT INTO branches(club_name,secret_location,manager_name,manager_contact,credential_hash) VALUES(?,?,?,?,?)").run(p.data.clubName,p.data.secretLocation,p.data.managerName,p.data.managerContact,hashPassword(p.data.password));const email="branch-"+r.lastInsertRowid+"@ghostclub.local";db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation,branch_id) VALUES('BRANCH_MANAGER',?,?,?,'Branch Manager',?)").run(email,hashPassword(p.data.password),p.data.managerName,r.lastInsertRowid);audit(req.user.sub,"BRANCH_CREATED","BRANCH",r.lastInsertRowid);return r.lastInsertRowid});res.status(201).json({branchId:id,managerLogin:"branch-"+id+"@ghostclub.local",note:"Use manager contact + password at branch login."})}
 catch(e){res.status(409).json({error:String(e.message).includes("UNIQUE")?"Club name or manager contact already exists":"Branch creation failed"})}
});

app.post("/api/branch/entry",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND status='ACTIVE' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");if(db.prepare("SELECT id FROM access_logs WHERE member_id=? AND exit_at IS NULL").get(m.id))throw Error("INSIDE");if(m.coin_balance<100)throw Error("LOW");const bal=m.coin_balance-100,ref=randomCode("ENTRY");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"ENTRY",-100,bal,ref,"Club entry");const a=db.prepare("INSERT INTO access_logs(member_id,branch_id,entry_reference) VALUES(?,?,?)").run(m.id,req.user.branchId,ref);audit(req.user.sub,"MEMBER_ENTRY","ACCESS_LOG",a.lastInsertRowid,{memberId:m.id});return{member:safeUser(db.prepare("SELECT * FROM users WHERE id=?").get(m.id)),accessId:a.lastInsertRowid}});res.json(out)}
 catch(e){const map={INVALID:[404,"Watermark not recognized"],INSIDE:[409,"Member is already inside"],LOW:[402,"Member needs at least 100 coins"]};const x=map[e.message]||[500,"Entry transaction failed"];res.status(x[0]).json({error:x[1]})}
});
app.post("/api/branch/exit",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 const a=db.prepare("SELECT a.* FROM access_logs a JOIN users u ON u.id=a.member_id WHERE a.branch_id=? AND u.watermark_id=? AND a.exit_at IS NULL ORDER BY a.id DESC LIMIT 1").get(req.user.branchId,p.data.watermarkId);
 if(!a)return res.status(404).json({error:"No active visit found at this branch"});db.prepare("UPDATE access_logs SET exit_at=datetime('now') WHERE id=?").run(a.id);audit(req.user.sub,"MEMBER_EXIT","ACCESS_LOG",a.id);res.json({message:"Exit recorded",exitAt:nowIso()});
});
app.post("/api/branch/pos",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid POS charge"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND status='ACTIVE' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");if(m.coin_balance<p.data.amount)throw Error("LOW");const bal=m.coin_balance-p.data.amount,ref=randomCode("POS");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"POS_DEBIT",-p.data.amount,bal,ref,p.data.note||"Club service");audit(req.user.sub,"POS_DEBIT","WALLET",m.id,{amount:p.data.amount,reference:ref});return{balance:bal,reference:ref}});res.json(out)}
 catch(e){res.status(e.message==="INVALID"?404:e.message==="LOW"?402:500).json({error:e.message==="INVALID"?"Watermark not recognized":e.message==="LOW"?"Insufficient coins":"POS transaction failed"})}
});
app.post("/api/branch/cash-topup",auth(["BRANCH_MANAGER"]),(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid cash top-up"});
 try{const out=transaction(()=>{const m=db.prepare("SELECT * FROM users WHERE role='MEMBER' AND status='ACTIVE' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");const bal=m.coin_balance+p.data.amount,ref=randomCode("CASH");db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(bal,m.id);db.prepare("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?,?)").run(m.id,req.user.branchId,"CASH_TOPUP",p.data.amount,bal,ref,p.data.note||"Verified cash desk deposit");audit(req.user.sub,"CASH_TOPUP","WALLET",m.id,{amount:p.data.amount,reference:ref});return{balance:bal,receipt:ref}});res.json(out)}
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
