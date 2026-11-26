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
import { auth, hashPassword, signToken, verifyPassword, revokeSession } from "./auth.js";
import { hashValue, nowIso, randomCode, safeUser } from "./utils.js";
import { putPrivateObject, deletePrivateObject, signedPrivateObjectUrl } from "./object-storage.js";
import { createGmailAuthorizationUrl, completeGmailAuthorization, getGmailStatus, sendInvitationEmail } from "./mailer.js";
import { createGoogleDriveAuthorizationUrl, completeGoogleDriveAuthorization, getGoogleDriveStatus, disconnectGoogleDrive } from "./google-drive.js";
import { googleStart, googleCallback } from "./oauth.js";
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
const configuredOrigins=(process.env.CORS_ORIGIN||"").split(",").map(v=>v.trim()).filter(Boolean);
const publicAppOrigin=process.env.PUBLIC_APP_URL?new URL(process.env.PUBLIC_APP_URL).origin:null;
const allowedOrigins=new Set([...configuredOrigins,"https://the-ghost-club.onrender.com",...(publicAppOrigin?[publicAppOrigin]:[])]);
app.use(cors({
 origin:(origin,cb)=>{
  if(!origin)return cb(null,true);
  if(allowedOrigins.has(origin))return cb(null,true);
  console.warn("[cors] blocked origin:",origin);
  return cb(new Error("CORS origin denied"));
 },
 credentials:false
}));
app.use(express.json({limit:"1mb"}));
app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:true,legacyHeaders:false}));
const authLimiter=rateLimit({windowMs:15*60*1000,limit:8,standardHeaders:true,legacyHeaders:false,message:{error:"Too many authentication attempts. Try again later."}});
app.use("/api/auth/admin-login",authLimiter);
app.use("/api/auth/member-login",authLimiter);
app.use("/api/auth/branch-login",authLimiter);
app.use("/api/auth/member-register",authLimiter);
const CARD_TIERS=["Slate","Silver","Titanium","Gold","Platinum","Sapphire","Emerald","Diamond","Obsidian","Sovereign"];
const cardArtCache=new Map();
app.get("/api/card-art/:tier",async(req,res)=>{
 const tier=CARD_TIERS.find(v=>v.toLowerCase()===String(req.params.tier||"").toLowerCase());
 if(!tier)return res.status(404).json({error:"Card artwork not found"});
 try{
  let data=cardArtCache.get(tier);
  if(!data){
   const upstream=await fetch("https://raw.githubusercontent.com/Debrajdutta-Developer/Photos-/main/"+tier+".png",{redirect:"follow"});
   if(!upstream.ok)throw new Error("Upstream artwork unavailable");
   const arrayBuffer=await upstream.arrayBuffer();
   data=Buffer.from(arrayBuffer);
   cardArtCache.set(tier,data);
  }
  res.set("Content-Type","image/png");
  res.set("Cache-Control","public, max-age=300, stale-while-revalidate=86400");
  res.send(data);
 }catch(error){
  console.error("[card-art]",tier,error.message);
  res.status(502).json({error:"Card artwork temporarily unavailable"});
 }
});
app.use(express.static(publicDir));

const upload=multer({dest:uploadDir,limits:{fileSize:5*1024*1024},fileFilter:(_,f,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(f.mimetype))});
const privateAssetUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024},fileFilter:(_,f,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(f.mimetype))});
const login=z.object({email:z.string().email(),password:z.string().min(8).max(128)});
const invite=z.object({fullName:z.string().min(2).max(100),designation:z.string().min(2).max(100),email:z.string().email().max(254),cardLevel:z.number().int().min(1).max(10).optional()});
const memberReg=z.object({inviteCode:z.string().min(8),email:z.string().email(),password:z.string().min(8).max(128),phone:z.string().min(5).max(30)});
const branch=z.object({clubName:z.string().min(2).max(100),secretLocation:z.string().min(2).max(180),managerName:z.string().min(2).max(100),managerContact:z.string().min(5).max(30),password:z.string().min(8).max(128),parentBranchId:z.number().int().positive().nullable().optional()});
const wm=z.object({watermarkId:z.string().min(8).max(40)});
const charge=z.object({watermarkId:z.string(),amount:z.number().int().positive().max(100000),note:z.string().max(200).optional()});

app.get("/api/health",(_,res)=>res.json({ok:true,service:"the-ghost-club",time:nowIso()}));
app.get("/api/auth/google/start",googleStart);
app.get("/api/auth/google/callback",googleCallback);

app.post("/api/auth/admin-login",async(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=await db.prepare("SELECT * FROM users WHERE email=? AND role='ADMIN' AND status='ACTIVE'").get(p.data.email.toLowerCase());
 if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 await audit(u.id,"LOGIN","USER",u.id);res.json({token:await signToken(u),user:safeUser(u)});
});
app.post("/api/auth/member-login",async(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const u=await db.prepare("SELECT * FROM users WHERE email=? AND role='MEMBER' AND status='ACTIVE'").get(p.data.email.toLowerCase());
 if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 await audit(u.id,"LOGIN","USER",u.id);res.json({token:await signToken(u),user:safeUser(u)});
});
app.post("/api/auth/branch-login",async(req,res)=>{
 const p=z.object({clubName:z.string(),managerContact:z.string(),password:z.string()}).safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid login format"});
 const b=await db.prepare("SELECT * FROM branches WHERE club_name=? AND manager_contact=? AND active=1").get(p.data.clubName,p.data.managerContact);
 if(!b||!verifyPassword(p.data.password,b.credential_hash))return res.status(401).json({error:"Invalid branch credentials"});
 const u=await db.prepare("SELECT * FROM users WHERE branch_id=? AND role='BRANCH_MANAGER'").get(b.id);if(!u)return res.status(403).json({error:"Manager account unavailable"});
 res.json({token:await signToken(u),user:safeUser(u),branch:{id:b.id,clubName:b.club_name,secretLocation:b.secret_location}});
});
app.post("/api/auth/member-register",async(req,res)=>{
 const p=memberReg.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid registration details"});
 const serial="GHOST-"+crypto.randomBytes(4).toString("hex").toUpperCase();let u;
 try {
  await transaction(async()=>{
   // Serialize redemption attempts for this invite. Only the transaction that
   // observes it unredeemed while holding the row lock may create a member.
   const inv=await db.prepare("SELECT * FROM invites WHERE code_hash=? FOR UPDATE").get(hashValue(p.data.inviteCode.trim().toUpperCase()));
   if(!inv||inv.redeemed_at||inv.revoked_at||new Date(inv.expires_at).getTime()<=Date.now())throw Error("INVITE_INVALID");
   if(inv.invite_email&&inv.invite_email.toLowerCase()!==p.data.email.toLowerCase())throw Error("INVITE_EMAIL_MISMATCH");
   if(await db.prepare("SELECT id FROM users WHERE email=?").get(p.data.email.toLowerCase()))throw Error("EMAIL_EXISTS");
   const r=await db.prepare("INSERT INTO users(role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash,card_level,referred_by_user_id) VALUES('MEMBER',?,?,?,?,?,?,?,?,?,?)").run(p.data.email.toLowerCase(),p.data.phone,hashPassword(p.data.password),inv.full_name,inv.designation,serial,inv.watermark_id,hashValue(inv.watermark_id),inv.card_level||1,inv.referrer_user_id||null);
   const redeemed=await db.prepare("UPDATE invites SET redeemed_at=NOW(),delivery_status='REDEEMED' WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL").run(inv.id);
   if(redeemed.changes!==1)throw Error("INVITE_INVALID");
   u=await db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid);
   await audit(null,"INVITE_REDEEMED","INVITE",inv.id,{memberId:u.id});
  });
 } catch(e) {
  if(e.message==="INVITE_INVALID")return res.status(400).json({error:"Invite link is invalid, expired, revoked, or already redeemed"});
  if(e.message==="INVITE_EMAIL_MISMATCH")return res.status(403).json({error:"This invitation was issued to a different email address"});
  if(e.message==="EMAIL_EXISTS"||e.code==="23505")return res.status(409).json({error:"Email already registered or member details already exist"});
  throw e;
 }
 res.status(201).json({token:await signToken(u),user:safeUser(u)});
});
app.post("/api/auth/logout",auth(["ADMIN","BRANCH_MANAGER","MEMBER"]),async(req,res)=>{
 await revokeSession(req.user.sid);await audit(req.user.sub,"LOGOUT","SESSION",null,{sessionId:req.user.sid});res.json({ok:true});
});
app.get("/api/me",auth(["ADMIN","BRANCH_MANAGER","MEMBER"]),async(req,res)=>{const u=await db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub);u?res.json({user:safeUser(u)}):res.status(404).json({error:"User not found"})});

app.get("/api/invites/validate",async(req,res)=>{
 const token=String(req.query.token||"").trim().toUpperCase();
 if(token.length<8||token.length>100)return res.status(400).json({error:"Invitation link is invalid"});
 const inv=await db.prepare("SELECT full_name,designation,invite_email,expires_at,redeemed_at,revoked_at FROM invites WHERE code_hash=?").get(hashValue(token));
 if(!inv||inv.redeemed_at||inv.revoked_at||new Date(inv.expires_at).getTime()<=Date.now())return res.status(404).json({error:"Invitation is invalid, expired, revoked, or already used"});
 if(!inv.invite_email)return res.status(409).json({error:"This is a legacy invitation code. Contact the administrator for an official email invitation."});
 res.json({valid:true,fullName:inv.full_name,designation:inv.designation,email:inv.invite_email,expiresAt:inv.expires_at});
});
app.get("/api/admin/card",auth(["ADMIN"]),async(req,res)=>{
 const u=await db.prepare("SELECT id,full_name,designation,status,card_level,serial_id,watermark_id FROM users WHERE id=? AND role='ADMIN'").get(req.user.sub);
 if(!u)return res.status(404).json({error:"Administrator card not found"});
 res.json({memberName:u.full_name,designation:u.designation||"Super Admin",serialId:u.serial_id,watermarkId:u.watermark_id,cardLevel:u.card_level||1,cardStatus:u.status||"ACTIVE",role:"ADMIN"});
});
app.post("/api/admin/card-level",auth(["ADMIN"]),async(req,res)=>{
 const p=z.object({level:z.number().int().min(1).max(10),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"A valid administrator card level and reason are required"});
 const u=await db.prepare("SELECT id,card_level FROM users WHERE id=? AND role='ADMIN'").get(req.user.sub);
 if(!u)return res.status(404).json({error:"Administrator account not found"});
 await db.prepare("UPDATE users SET card_level=? WHERE id=? AND role='ADMIN'").run(p.data.level,u.id);
 await audit(u.id,"ADMIN_CARD_LEVEL_UPDATED","USER",u.id,{from:u.card_level,to:p.data.level,reason:p.data.reason});
 res.json({ok:true,cardLevel:p.data.level});
});
app.get("/api/admin/google-drive/status",auth(["ADMIN"]),async(req,res)=>res.json(await getGoogleDriveStatus()));
app.post("/api/admin/google-drive/connect",auth(["ADMIN"]),async(req,res)=>{
 try{res.json({authorizationUrl:await createGoogleDriveAuthorizationUrl(req.user.sub)});}
 catch(error){res.status(503).json({error:"Google Drive OAuth setup is incomplete. Configure the Google OAuth client on Render first."});}
});
app.post("/api/admin/google-drive/disconnect",auth(["ADMIN"]),async(req,res)=>{
 try{
  await disconnectGoogleDrive();
  await audit(req.user.sub,"GOOGLE_DRIVE_DISCONNECTED","INTEGRATION",null);
  res.json({ok:true});
 }catch(error){
  res.status(500).json({error:"Google Drive disconnect failed."});
 }
});
app.get("/api/integrations/google-drive/callback",async(req,res)=>{
 try{
  if(req.query.error)throw new Error("Google authorization was cancelled.");
  const code=String(req.query.code||""),state=String(req.query.state||"");
  if(!code||!state)throw new Error("Google Drive authorization response is incomplete.");
  const connected=await completeGoogleDriveAuthorization(code,state);
  await audit(connected.adminId,"GOOGLE_DRIVE_CONNECTED","INTEGRATION",null,{email:connected.email});
  res.redirect("/?drive=connected");
 }catch(error){
  console.error("[google-drive-oauth] callback failed:",error.message);
  res.redirect("/?drive=connection-failed");
 }
});
app.get("/api/admin/gmail/status",auth(["ADMIN"]),async(req,res)=>res.json(await getGmailStatus()));
app.post("/api/admin/gmail/connect",auth(["ADMIN"]),async(req,res)=>{
 try{res.json({authorizationUrl:await createGmailAuthorizationUrl(req.user.sub)});}
 catch(error){
  console.error("[gmail-oauth] connect setup failed:", {
   message: error?.message || "Unknown configuration error",
   clientIdConfigured: Boolean(process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID),
   clientSecretConfigured: Boolean(process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET),
   redirectUriConfigured: Boolean(process.env.GMAIL_REDIRECT_URI),
   jwtSecretConfigured: Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32)
  });
  res.status(503).json({error:"Gmail OAuth setup is incomplete. Check the server logs for the missing configuration flag."});
 }
});
app.post("/api/admin/gmail/disconnect",auth(["ADMIN"]),async(req,res)=>{
 await db.prepare("DELETE FROM integration_secrets WHERE provider='gmail'").run();
 await audit(req.user.sub,"GMAIL_DISCONNECTED","INTEGRATION",null);
 res.json({ok:true});
});
app.get("/api/integrations/gmail/callback",async(req,res)=>{
 try{
  if(req.query.error)throw new Error("Google authorization was cancelled.");
  const code=String(req.query.code||""),state=String(req.query.state||"");
  if(!code||!state)throw new Error("Google authorization response is incomplete.");
  const connected=await completeGmailAuthorization(code,state);
  await audit(connected.adminId,"GMAIL_CONNECTED","INTEGRATION",null,{email:connected.email});
  res.redirect("/?gmail=connected");
 }catch(error){
  console.error("[gmail-oauth] callback failed:",error.message);
  res.redirect("/?gmail=connection-failed");
 }
});
app.get("/api/admin/invites",auth(["ADMIN"]),async(req,res)=>{
 const invites=await db.prepare("SELECT id,full_name,designation,invite_email,CASE WHEN redeemed_at IS NOT NULL THEN 'REDEEMED' WHEN revoked_at IS NOT NULL THEN 'REVOKED' WHEN expires_at<=NOW() THEN 'EXPIRED' ELSE delivery_status END AS delivery_status,expires_at,sent_at,redeemed_at,revoked_at,created_at FROM invites ORDER BY id DESC LIMIT 100").all();
 res.json({invites});
});
app.post("/api/admin/invites",auth(["ADMIN"]),async(req,res)=>{
 const p=invite.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Full name, designation and a valid recipient email are required"});
 const gmail=await getGmailStatus();
 if(!gmail.connected)return res.status(503).json({error:"Connect the company Gmail sender before creating an email invitation."});
 const code="INV-"+crypto.randomBytes(32).toString("hex").toUpperCase(),seed=crypto.randomBytes(4).toString("hex").toUpperCase(),watermark="GHOST-WM-"+seed.slice(0,4)+"-"+seed.slice(4,6),expires=new Date(Date.now()+7*86400000).toISOString();
 const r=await db.prepare("INSERT INTO invites(code_hash,full_name,designation,contact,watermark_id,expires_at,referrer_user_id,card_level,invite_email,delivery_status) VALUES(?,?,?,?,?,?,?,?,?,'PENDING')").run(hashValue(code),p.data.fullName,p.data.designation,p.data.email.toLowerCase(),watermark,expires,req.user.sub,p.data.cardLevel||1,p.data.email.toLowerCase());
 try{
  const base=(process.env.PUBLIC_APP_URL||"https://the-ghost-club.onrender.com").replace(/\/$/,"");
  await sendInvitationEmail({to:p.data.email.toLowerCase(),fullName:p.data.fullName,redeemUrl:base+"/?redeem="+encodeURIComponent(code),expiresAt:expires});
  await db.prepare("UPDATE invites SET delivery_status='SENT',sent_at=NOW(),last_delivery_error=NULL WHERE id=?").run(r.lastInsertRowid);
  await audit(req.user.sub,"INVITE_EMAIL_SENT","INVITE",r.lastInsertRowid,{recipient:p.data.email.toLowerCase()});
  res.status(201).json({ok:true,inviteId:r.lastInsertRowid,deliveryStatus:"SENT",recipient:p.data.email.toLowerCase(),watermarkId:watermark,expiresAt:expires,cardLevel:p.data.cardLevel||1});
 }catch(error){
  await db.prepare("UPDATE invites SET delivery_status='FAILED',last_delivery_error=? WHERE id=?").run(String(error.message||"Email delivery failed").slice(0,500),r.lastInsertRowid);
  await audit(req.user.sub,"INVITE_EMAIL_FAILED","INVITE",r.lastInsertRowid);
  res.status(502).json({error:"Invitation was recorded but the email could not be delivered. Check the Gmail connection and create a replacement invitation.",inviteId:r.lastInsertRowid});
 }
});
app.post("/api/admin/invites/:id/revoke",auth(["ADMIN"]),async(req,res)=>{
 const row=await db.prepare("SELECT id,redeemed_at,revoked_at FROM invites WHERE id=?").get(req.params.id);
 if(!row)return res.status(404).json({error:"Invitation not found"});
 if(row.redeemed_at)return res.status(409).json({error:"A redeemed invitation cannot be revoked"});
 await db.prepare("UPDATE invites SET revoked_at=NOW(),delivery_status='REVOKED' WHERE id=? AND redeemed_at IS NULL").run(row.id);
 await audit(req.user.sub,"INVITE_REVOKED","INVITE",row.id);
 res.json({ok:true,status:"REVOKED"});
});
app.get("/api/admin/members/search",auth(["ADMIN"]),async(req,res)=>{
 const q=String(req.query.q||"").trim().toLowerCase();
 if(q.length<2||q.length>120)return res.status(400).json({error:"Enter at least 2 characters to search members"});
 const pattern="%"+q+"%";
 const members=await db.prepare(`
  SELECT u.id,u.full_name,u.designation,u.serial_id,u.watermark_id,u.coin_balance,u.status,u.card_level,u.referred_by_user_id,u.created_at,
   (SELECT COUNT(*) FROM access_logs a WHERE a.member_id=u.id) visits
  FROM users u
  WHERE UPPER(TRIM(u.role))='MEMBER' AND (
   LOWER(u.full_name) LIKE ? OR LOWER(COALESCE(u.email,'')) LIKE ? OR
   LOWER(COALESCE(u.serial_id,'')) LIKE ? OR LOWER(COALESCE(u.watermark_id,'')) LIKE ?
  )
  ORDER BY u.created_at DESC LIMIT 50
 `).all(pattern,pattern,pattern,pattern);
 res.json({members});
});
app.get("/api/admin/overview",auth(["ADMIN"]),async(req,res)=>{
 const stats={
  members:(await db.prepare("SELECT COUNT(*)::int c FROM users WHERE UPPER(TRIM(role))='MEMBER'").get()).c,
  branches:(await db.prepare("SELECT COUNT(*) c FROM branches WHERE active=1").get()).c,
  inside:(await db.prepare("SELECT COUNT(*) c FROM access_logs WHERE exit_at IS NULL").get()).c,
  coins:(await db.prepare("SELECT COALESCE(SUM(coin_balance),0) c FROM users WHERE UPPER(TRIM(role))='MEMBER'").get()).c
 };
 const access=await db.prepare("SELECT a.*,u.full_name member_name,b.club_name FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id ORDER BY a.id DESC LIMIT 50").all();
 res.json({stats,access});
});
app.get("/api/admin/dashboard",auth(["ADMIN"]),async(req,res)=>{
 const stats={
  members:(await db.prepare("SELECT COUNT(*) c FROM users WHERE UPPER(TRIM(role))='MEMBER'").get()).c,
  activeMembers:(await db.prepare("SELECT COUNT(*)::int c FROM users WHERE UPPER(TRIM(role))='MEMBER' AND status='ACTIVE'").get()).c,
  branches:(await db.prepare("SELECT COUNT(*) c FROM branches WHERE active=1").get()).c,
  inside:(await db.prepare("SELECT COUNT(*) c FROM access_logs WHERE exit_at IS NULL").get()).c,
  coins:(await db.prepare("SELECT COALESCE(SUM(coin_balance),0) c FROM users WHERE UPPER(TRIM(role))='MEMBER'").get()).c,
  // Count only valid, successfully delivered invitations as awaiting redemption.
  pendingInvites:(await db.prepare("SELECT COUNT(*)::int c FROM invites WHERE UPPER(TRIM(delivery_status))='SENT' AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at>NOW()").get()).c,
  failedInvites:(await db.prepare("SELECT COUNT(*)::int c FROM invites WHERE UPPER(TRIM(delivery_status))='FAILED'").get()).c,
  redeemedInvites:(await db.prepare("SELECT COUNT(*)::int c FROM invites WHERE redeemed_at IS NOT NULL").get()).c,
  // Use the club's India timezone explicitly instead of the database server timezone.
  memberLoginsToday:(await db.prepare("SELECT COUNT(*)::int c FROM audit_logs a JOIN users u ON u.id=a.actor_user_id WHERE UPPER(TRIM(a.action))='LOGIN' AND UPPER(TRIM(u.role))='MEMBER' AND a.created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AND a.created_at < ((date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')").get()).c,
  memberLogoutsToday:(await db.prepare("SELECT COUNT(*)::int c FROM audit_logs a JOIN users u ON u.id=a.actor_user_id WHERE UPPER(TRIM(a.action))='LOGOUT' AND UPPER(TRIM(u.role))='MEMBER' AND a.created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AND a.created_at < ((date_trunc('day', NOW() AT TIME ZONE 'Asia/Kolkata') + INTERVAL '1 day') AT TIME ZONE 'Asia/Kolkata')").get()).c,
  paymentPending:(await db.prepare("SELECT COUNT(*)::int c FROM payment_intents WHERE UPPER(TRIM(status))='PENDING'").get()).c,
  paymentVolume:(await db.prepare("SELECT COALESCE(SUM(CASE WHEN status='CONFIRMED' THEN amount ELSE 0 END),0) c FROM payment_intents").get()).c
 };
 // PostgreSQL drivers may return aggregate values as strings depending on type parser configuration.
 for (const key of Object.keys(stats)) stats[key]=Number(stats[key] ?? 0);
 const daily=await db.prepare(`
  SELECT created_at::date AS day,
   COALESCE(SUM(CASE WHEN amount>0 THEN amount ELSE 0 END),0) credits,
   COALESCE(SUM(CASE WHEN amount<0 THEN -amount ELSE 0 END),0) debits,
   COUNT(*) transactions
  FROM wallet_transactions
  WHERE created_at>=NOW()-INTERVAL '13 days'
  GROUP BY created_at::date ORDER BY day
 `).all();
 const branches=await db.prepare(`
  SELECT b.id,b.club_name,b.manager_name,b.active,b.parent_branch_id,b.hierarchy_level,
   (SELECT COUNT(*) FROM users u WHERE u.branch_id=b.id AND u.role='BRANCH_MANAGER') managers,
   (SELECT COUNT(*) FROM access_logs a WHERE a.branch_id=b.id AND a.entry_at::date=CURRENT_DATE) todayEntries,
   (SELECT COUNT(*) FROM access_logs a WHERE a.branch_id=b.id AND a.exit_at IS NULL) inside
  FROM branches b ORDER BY todayEntries DESC,b.id DESC
 `).all();
 const members=await db.prepare(`
  SELECT u.id,u.full_name,u.designation,u.serial_id,u.watermark_id,u.coin_balance,u.status,u.card_level,u.referred_by_user_id,u.created_at,
   (SELECT COUNT(*) FROM access_logs a WHERE a.member_id=u.id) visits
  FROM users u WHERE UPPER(TRIM(u.role))='MEMBER' ORDER BY u.created_at DESC LIMIT 30
 `).all();
 const payments=await db.prepare(`
  SELECT p.reference,p.amount,p.method,p.status,p.provider,p.created_at,u.full_name
  FROM payment_intents p JOIN users u ON u.id=p.member_id
  ORDER BY p.id DESC LIMIT 25
 `).all();
 const audit=await db.prepare(`
  SELECT a.action,a.entity_type,a.entity_id,a.created_at,
   COALESCE(u.full_name,u.email,'SYSTEM') actor
  FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id
  ORDER BY a.id DESC LIMIT 30
 `).all();
 const access=await db.prepare(`
  SELECT a.id,a.entry_at,a.exit_at,u.full_name member_name,b.club_name,
   CASE WHEN a.exit_at IS NULL THEN 'INSIDE' ELSE 'EXITED' END status
  FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id
  ORDER BY a.id DESC LIMIT 50
 `).all();
 const payload={stats,daily,branches,members,payments,audit,access};
 const valid=payload.stats&&Number.isFinite(payload.stats.members)&&Number.isFinite(payload.stats.branches)&&
  Array.isArray(payload.daily)&&Array.isArray(payload.branches)&&Array.isArray(payload.members)&&
  Array.isArray(payload.payments)&&Array.isArray(payload.audit)&&Array.isArray(payload.access);
 if(!valid){
  console.error("[admin-dashboard] Response contract validation failed",{
   statsTypes:Object.fromEntries(Object.entries(stats).map(([key,value])=>[key,typeof value])),
   stats,
   arrays:Object.fromEntries(["daily","branches","members","payments","audit","access"].map(key=>[key,Array.isArray(payload[key])])),
  });
  return res.status(500).json({error:"Admin dashboard data is temporarily unavailable",code:"ADMIN_DASHBOARD_CONTRACT_ERROR"});
 }
 console.info("[admin-dashboard] metrics",{stats,membersReturned:members.length,branchesReturned:branches.length,auditReturned:audit.length,accessReturned:access.length});
 res.json(payload);
});
app.post("/api/admin/members/:id/status",auth(["ADMIN"]),async(req,res)=>{
 const p=z.object({status:z.enum(["ACTIVE","SUSPENDED"]),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Status and reason are required"});
 const u=await db.prepare("SELECT id,full_name,status FROM users WHERE id=? AND role='MEMBER'").get(req.params.id);
 if(!u)return res.status(404).json({error:"Member not found"});
 await db.prepare("UPDATE users SET status=? WHERE id=?").run(p.data.status,u.id);
 await audit(req.user.sub,p.data.status==="SUSPENDED"?"MEMBER_SUSPENDED":"MEMBER_REACTIVATED","USER",u.id,{reason:p.data.reason});
 res.json({ok:true,status:p.data.status});
});
app.post("/api/admin/members/:id/card-level",auth(["ADMIN"]),async(req,res)=>{
 const p=z.object({level:z.number().int().min(1).max(10),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"A valid VIP level and reason are required"});
 const member=await db.prepare("SELECT id,full_name,card_level FROM users WHERE id=? AND role='MEMBER'").get(req.params.id);
 if(!member)return res.status(404).json({error:"Member not found"});
 await db.prepare("UPDATE users SET card_level=? WHERE id=?").run(p.data.level,member.id);
 await audit(req.user.sub,"MEMBERSHIP_LEVEL_ISSUED","USER",member.id,{from:member.card_level,to:p.data.level,reason:p.data.reason});
 res.json({ok:true,cardLevel:p.data.level,memberName:member.full_name});
});
app.post("/api/admin/members/:id/coin-adjustment",auth(["ADMIN"]),async(req,res)=>res.status(410).json({error:"Manual coin balance adjustment is disabled. No internal balance represents stored value."}));
app.post("/api/admin/branches/:id/status",auth(["ADMIN"]),async(req,res)=>{
 const p=z.object({active:z.boolean(),reason:z.string().min(3).max(300)}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Active status and reason are required"});
 const b=await db.prepare("SELECT id,club_name,active FROM branches WHERE id=?").get(req.params.id);
 if(!b)return res.status(404).json({error:"Club not found"});
 await db.prepare("UPDATE branches SET active=? WHERE id=?").run(p.data.active,b.id);
 await audit(req.user.sub,p.data.active?"CLUB_REACTIVATED":"CLUB_SUSPENDED","BRANCH",b.id,{reason:p.data.reason});
 res.json({ok:true,active:Boolean(p.data.active)});
});
app.post("/api/admin/branches",auth(["ADMIN"]),async(req,res)=>{
 const p=branch.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid branch details"});
 try{
  const parent=p.data.parentBranchId?await db.prepare("SELECT id,hierarchy_level FROM branches WHERE id=? AND active=1").get(p.data.parentBranchId):null;
  if(p.data.parentBranchId&&!parent)return res.status(404).json({error:"Parent branch not found"});
  const level=parent?parent.hierarchy_level-1:9;
  if(level<1)return res.status(400).json({error:"Maximum branch depth reached"});
  const id=await transaction(async()=>{
   const r=await db.prepare("INSERT INTO branches(club_name,secret_location,manager_name,manager_contact,credential_hash,parent_branch_id,hierarchy_level) VALUES(?,?,?,?,?,?,?)").run(p.data.clubName,p.data.secretLocation,p.data.managerName,p.data.managerContact,hashPassword(p.data.password),parent?parent.id:null,level);
   const email="branch-"+r.lastInsertRowid+"@ghostclub.local";
   await db.prepare("INSERT INTO users(role,email,password_hash,full_name,designation,branch_id) VALUES('BRANCH_MANAGER',?,?,?,'Branch Manager',?)").run(email,hashPassword(p.data.password),p.data.managerName,r.lastInsertRowid);
   await audit(req.user.sub,"BRANCH_CREATED","BRANCH",r.lastInsertRowid,{parentBranchId:parent?parent.id:null,hierarchyLevel:level});
   return r.lastInsertRowid;
  });
  res.status(201).json({branchId:id,hierarchyLevel:level,managerLogin:"branch-"+id+"@ghostclub.local",note:"Use manager contact + password at branch login."});
 }catch(e){res.status(409).json({error:String(e.message).includes("UNIQUE")?"Club name or manager contact already exists":"Branch creation failed"})}
});

app.get("/api/branch/dashboard",auth(["BRANCH_MANAGER"]),async(req,res)=>{const b=await db.prepare("SELECT id,club_name,parent_branch_id,hierarchy_level,active FROM branches WHERE id=?").get(req.user.branchId);if(!b)return res.status(404).json({error:"Branch not found"});const children=await db.prepare("SELECT id,club_name,hierarchy_level,active FROM branches WHERE parent_branch_id=? ORDER BY club_name").all(b.id);const counts=await db.prepare("SELECT COUNT(*) members FROM users WHERE UPPER(TRIM(role))='MEMBER' AND branch_id=?").get(b.id);const activity=await db.prepare("SELECT COUNT(*) entries FROM access_logs WHERE branch_id=? AND entry_at::date=CURRENT_DATE").get(b.id);res.json({branch:b,children,counts,activity})});

app.post("/api/branch/entry",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 try{const out=await transaction(async()=>{const m=await db.prepare("SELECT * FROM users WHERE UPPER(TRIM(role))='MEMBER' AND status='ACTIVE' AND watermark_id=?").get(p.data.watermarkId);if(!m)throw Error("INVALID");if(await db.prepare("SELECT id FROM access_logs WHERE member_id=? AND exit_at IS NULL").get(m.id))throw Error("INSIDE");const ref=randomCode("ACCESS");const row=await db.prepare("INSERT INTO access_logs(member_id,branch_id,entry_reference) VALUES(?,?,?)").run(m.id,req.user.branchId,ref);await audit(req.user.sub,"MEMBER_ENTRY","ACCESS_LOG",row.lastInsertRowid,{memberId:m.id,fee:0});return{member:safeUser(await db.prepare("SELECT * FROM users WHERE id=?").get(m.id)),accessId:row.lastInsertRowid,fee:0}});res.json(out)}
 catch(e){const map={INVALID:[404,"Watermark not recognized"],INSIDE:[409,"Member is already inside"]};const x=map[e.message]||[500,"Entry verification failed"];res.status(x[0]).json({error:x[1]})}
});
app.post("/api/branch/exit",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 const a=await db.prepare("SELECT a.* FROM access_logs a JOIN users u ON u.id=a.member_id WHERE a.branch_id=? AND u.watermark_id=? AND a.exit_at IS NULL ORDER BY a.id DESC LIMIT 1").get(req.user.branchId,p.data.watermarkId);
 if(!a)return res.status(404).json({error:"No active visit found at this branch"});await db.prepare("UPDATE access_logs SET exit_at=NOW() WHERE id=?").run(a.id);await audit(req.user.sub,"MEMBER_EXIT","ACCESS_LOG",a.id);res.json({message:"Exit recorded",exitAt:nowIso()});
});
app.post("/api/branch/pos",auth(["BRANCH_MANAGER"]),async(req,res)=>res.status(410).json({error:"Legacy coin POS is disabled. Merchant checkout requires an authorised issuer."}));
app.post("/api/branch/cash-topup",auth(["BRANCH_MANAGER"]),async(req,res)=>res.status(410).json({error:"Cash-to-coin top-up is disabled. No cash desk coin issuance is permitted."}));
app.get("/api/member/wallet",auth(["MEMBER"]),async(req,res)=>res.status(410).json({error:"Legacy internal coin balances are not a payment wallet. Issuer integration is pending."}));
app.get("/api/member/card",auth(["MEMBER"]),async(req,res)=>{const u=await db.prepare("SELECT * FROM users WHERE id=?").get(req.user.sub);res.json({memberName:u.full_name,designation:u.designation,serialId:u.serial_id,watermarkId:u.watermark_id,cardLevel:u.card_level||1,cardStatus:u.status||"ACTIVE"})});
const paymentIntentSchema=z.object({amount:z.number().int().positive().max(100000),method:z.enum(["UPI","CARD","NETBANKING","USDT"]),idempotencyKey:z.string().min(16).max(100)});
const PAYMENT_HMAC=process.env.PAYMENT_HMAC_SECRET||"dev-only-change-me";
function paymentSignature(body){return crypto.createHmac("sha256",PAYMENT_HMAC).update(body).digest("hex")}
app.post("/api/member/payment-intent",auth(["MEMBER"]),async(req,res)=>res.status(410).json({error:"Legacy payment intent is disabled. No funds or coins can be purchased through this endpoint."}));
app.post("/api/payments/sandbox/confirm",auth(["ADMIN"]),async(req,res)=>res.status(410).json({error:"Legacy sandbox confirmation is disabled. It cannot credit member balances."}));
app.post("/api/assets",auth(["ADMIN","MEMBER"]),async(req,res)=>res.status(410).json({error:"Member card assets are locked to the official tier templates."}));
app.post("/api/admin/assets",auth(["ADMIN"]),privateAssetUpload.single("asset"),async(req,res)=>{
 if(!req.file)return res.status(400).json({error:"PNG, JPEG or WebP image required"});
 const ext={ "image/png":"png","image/jpeg":"jpg","image/webp":"webp" }[req.file.mimetype];
 if(!ext)return res.status(415).json({error:"Unsupported image type"});
 const key="official/"+crypto.randomUUID()+"."+ext;
 await putPrivateObject({key,body:req.file.buffer,contentType:req.file.mimetype});
 try{
  const row=await transaction(async()=>{
   const inserted=await db.prepare("INSERT INTO assets(owner_user_id,object_key,content_type,size_bytes) VALUES(?,?,?,?)").run(req.user.sub,key,req.file.mimetype,req.file.size);
   await audit(req.user.sub,"PRIVATE_ASSET_UPLOADED","ASSET",inserted.lastInsertRowid,{contentType:req.file.mimetype,sizeBytes:req.file.size});
   return inserted;
  });
  res.status(201).json({id:row.lastInsertRowid,objectKey:key,url:await signedPrivateObjectUrl(key)});
 }catch(error){
  await deletePrivateObject(key).catch(()=>{});
  throw error;
 }
});
app.get("/api/admin/assets/:id/url",auth(["ADMIN"]),async(req,res)=>{
 const asset=await db.prepare("SELECT id,object_key,content_type FROM assets WHERE id=?").get(req.params.id);
 if(!asset)return res.status(404).json({error:"Asset not found"});
 res.json({id:asset.id,contentType:asset.content_type,url:await signedPrivateObjectUrl(asset.object_key)});
});
app.get("/api/member/assets",auth(["MEMBER","ADMIN"]),async(req,res)=>res.status(410).json({error:"Card customization is disabled. Official card tiers use fixed templates."}));
app.put("/api/member/assets",auth(["MEMBER","ADMIN"]),async(req,res)=>res.status(410).json({error:"Card customization is disabled. Official card tiers use fixed templates."}));
app.use("/uploads",express.static(uploadDir,{maxAge:"1h"}));
app.use((req,res,next)=>{if(req.method==="GET"&&req.accepts("html"))return res.sendFile(path.join(publicDir,"index.html"));next()});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:"Internal server error"})});
app.listen(port,"0.0.0.0",()=>console.log("The Ghost Club listening on port "+port));
