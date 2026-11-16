import "./env.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { query, transaction, audit } from "./db.js";
import { auth, hashPassword, signToken, verifyPassword } from "./auth.js";
import { hashValue, nowIso, randomCode, safeUser } from "./utils.js";
import { putPrivateObject, signedPrivateObjectUrl, deletePrivateObject } from "./object-storage.js";
import { googleStart, googleCallback } from "./oauth.js";

const app=express();
const port=Number(process.env.PORT||3000);
const publicDir=path.resolve("public");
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
app.set("trust proxy",1);
app.disable("x-powered-by");
app.use(cors({origin:process.env.CORS_ORIGIN||true,credentials:false}));
app.use(express.json({limit:"1mb"}));
app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:true,legacyHeaders:false}));
app.use(express.static(publicDir));

const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024},fileFilter:(_,f,cb)=>cb(null,/^image\/(png|jpeg|webp)$/.test(f.mimetype))});
const login=z.object({email:z.string().email(),password:z.string().min(8).max(128)});
const invite=z.object({fullName:z.string().min(2).max(100),designation:z.string().min(2).max(100),contact:z.string().min(3).max(120)});
const memberReg=z.object({inviteCode:z.string().min(8),email:z.string().email(),password:z.string().min(8).max(128),phone:z.string().min(5).max(30)});
const branch=z.object({clubName:z.string().min(2).max(100),secretLocation:z.string().min(2).max(180),managerName:z.string().min(2).max(100),managerContact:z.string().min(5).max(30),password:z.string().min(8).max(128)});
const wm=z.object({watermarkId:z.string().min(8).max(40)});
const charge=z.object({watermarkId:z.string(),amount:z.number().int().positive().max(100000),note:z.string().max(200).optional()});
const paymentIntentSchema=z.object({amount:z.number().int().positive().max(100000),method:z.enum(["UPI","CARD","NETBANKING","USDT"]),idempotencyKey:z.string().min(16).max(100)});
const PAYMENT_HMAC=process.env.PAYMENT_HMAC_SECRET||"dev-only-change-me";
const paymentSignature=body=>crypto.createHmac("sha256",PAYMENT_HMAC).update(body).digest("hex");

app.get("/api/health",async(_req,res)=>{
 const result=await query("SELECT 1 AS ok");
 res.json({ok:result.rows[0].ok===1,service:"the-ghost-club",database:"connected",time:nowIso()});
});
app.get("/api/auth/google/start",googleStart);
app.get("/api/auth/google/callback",googleCallback);

app.get("/api/neon/function-health",async(_req,res)=>{
 const url=process.env.NEON_FUNCTION_URL||(process.env.NEON_BRANCH_ID&&process.env.NEON_FUNCTION_HOST_SUFFIX?"https://"+process.env.NEON_BRANCH_ID+"-hello."+process.env.NEON_FUNCTION_HOST_SUFFIX+"/":null);
 if(!url)return res.status(503).json({ok:false,error:"Neon Function URL is not configured"});
 const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
 const body=await response.text();
 if(!response.ok||!body.includes("Hello from Neon Functions"))return res.status(502).json({ok:false,status:response.status});
 res.json({ok:true,function:"hello",response:body});
});

app.post("/api/auth/admin-login",async(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const result=await query("SELECT * FROM users WHERE email=$1 AND role='ADMIN'",[p.data.email.toLowerCase()]);
 const u=result.rows[0];if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 await transaction(client=>audit(client,u.id,"LOGIN","USER",u.id));
 res.json({token:signToken(u),user:safeUser(u)});
});
app.post("/api/auth/member-login",async(req,res)=>{
 const p=login.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid credentials format"});
 const result=await query("SELECT * FROM users WHERE email=$1 AND role='MEMBER'",[p.data.email.toLowerCase()]);
 const u=result.rows[0];if(!u||!verifyPassword(p.data.password,u.password_hash))return res.status(401).json({error:"Invalid credentials"});
 const fresh=await transaction(async client=>{
  const locked=await client.query("SELECT * FROM users WHERE id=$1 FOR UPDATE",[u.id]);
  const member=locked.rows[0];
  if(!member.welcome_credited){
   const updated=await client.query("UPDATE users SET coin_balance=coin_balance+300,welcome_credited=TRUE WHERE id=$1 RETURNING coin_balance",[u.id]);
   await client.query("INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES($1,'WELCOME',300,$2,$3,$4)",[u.id,updated.rows[0].coin_balance,randomCode("WELCOME"),"300 welcome coins"]);
   await audit(client,u.id,"WELCOME_CREDIT","USER",u.id);
  }
  return (await client.query("SELECT * FROM users WHERE id=$1",[u.id])).rows[0];
 });
 res.json({token:signToken(fresh),user:safeUser(fresh)});
});
app.post("/api/auth/branch-login",async(req,res)=>{
 const p=z.object({clubName:z.string(),managerContact:z.string(),password:z.string()}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid login format"});
 const b=(await query("SELECT * FROM branches WHERE club_name=$1 AND manager_contact=$2 AND active=TRUE",[p.data.clubName,p.data.managerContact])).rows[0];
 if(!b||!verifyPassword(p.data.password,b.credential_hash))return res.status(401).json({error:"Invalid branch credentials"});
 const u=(await query("SELECT * FROM users WHERE branch_id=$1 AND role='BRANCH_MANAGER'",[b.id])).rows[0];
 if(!u)return res.status(403).json({error:"Manager account unavailable"});
 res.json({token:signToken(u),user:safeUser(u),branch:{id:b.id,clubName:b.club_name,secretLocation:b.secret_location}});
});
app.post("/api/auth/member-register",async(req,res)=>{
 const p=memberReg.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid registration details"});
 const serial="GHOST-"+crypto.randomBytes(4).toString("hex").toUpperCase();
 try{
  const u=await transaction(async client=>{
   const inv=(await client.query("SELECT * FROM invites WHERE code_hash=$1 AND redeemed_at IS NULL AND expires_at>NOW() FOR UPDATE",[hashValue(p.data.inviteCode.trim().toUpperCase())])).rows[0];
   if(!inv)throw Error("INVITE_INVALID");
   const existing=await client.query("SELECT id FROM users WHERE email=$1",[p.data.email.toLowerCase()]);
   if(existing.rowCount)throw Error("EMAIL_EXISTS");
   const created=await client.query("INSERT INTO users(role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash) VALUES('MEMBER',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
    [p.data.email.toLowerCase(),p.data.phone,hashPassword(p.data.password),inv.full_name,inv.designation,serial,inv.watermark_id,hashValue(inv.watermark_id)]);
   await client.query("UPDATE invites SET redeemed_at=NOW() WHERE id=$1",[inv.id]);
   await audit(client,null,"INVITE_REDEEMED","INVITE",inv.id,{memberId:created.rows[0].id});
   return created.rows[0];
  });
  res.status(201).json({token:signToken(u),user:safeUser(u)});
 }catch(e){if(e.message==="INVITE_INVALID")return res.status(400).json({error:"Invite code is invalid, expired, or already redeemed"});if(e.message==="EMAIL_EXISTS"||e.code==="23505")return res.status(409).json({error:"Email already registered"});throw e;}
});
app.get("/api/me",auth(["ADMIN","BRANCH_MANAGER","MEMBER"]),async(req,res)=>{
 const u=(await query("SELECT * FROM users WHERE id=$1",[req.user.sub])).rows[0];
 u?res.json({user:safeUser(u)}):res.status(404).json({error:"User not found"});
});

app.post("/api/admin/invites",auth(["ADMIN"]),async(req,res)=>{
 const p=invite.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid invite details"});
 const code=randomCode("INV"),seed=crypto.randomBytes(4).toString("hex").toUpperCase(),watermark="GHOST-WM-"+seed.slice(0,4)+"-"+seed.slice(4,6),expires=new Date(Date.now()+7*86400000).toISOString();
 const created=await transaction(async client=>{
  const r=await client.query("INSERT INTO invites(code_hash,full_name,designation,contact,watermark_id,expires_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[hashValue(code),p.data.fullName,p.data.designation,p.data.contact,watermark,expires]);
  await audit(client,req.user.sub,"INVITE_CREATED","INVITE",r.rows[0].id);
  return r.rows[0];
 });
 res.status(201).json({inviteCode:code,watermarkId:watermark,expiresAt:expires,fullName:p.data.fullName,id:created.id});
});
app.get("/api/admin/overview",auth(["ADMIN"]),async(_req,res)=>{
 const [members,branches,inside,coins,access]=await Promise.all([
  query("SELECT COUNT(*)::int AS c FROM users WHERE role='MEMBER'"),
  query("SELECT COUNT(*)::int AS c FROM branches WHERE active=TRUE"),
  query("SELECT COUNT(*)::int AS c FROM access_logs WHERE exit_at IS NULL"),
  query("SELECT COALESCE(SUM(coin_balance),0)::bigint AS c FROM users WHERE role='MEMBER'"),
  query("SELECT a.*,u.full_name AS member_name,b.club_name FROM access_logs a JOIN users u ON u.id=a.member_id JOIN branches b ON b.id=a.branch_id ORDER BY a.id DESC LIMIT 50")
 ]);
 res.json({stats:{members:members.rows[0].c,branches:branches.rows[0].c,inside:inside.rows[0].c,coins:Number(coins.rows[0].c)},access:access.rows});
});
app.post("/api/admin/branches",auth(["ADMIN"]),async(req,res)=>{
 const p=branch.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid branch details"});
 try{
  const id=await transaction(async client=>{
   const created=await client.query("INSERT INTO branches(club_name,secret_location,manager_name,manager_contact,credential_hash) VALUES($1,$2,$3,$4,$5) RETURNING id",
    [p.data.clubName,p.data.secretLocation,p.data.managerName,p.data.managerContact,hashPassword(p.data.password)]);
   const branchId=created.rows[0].id,email="branch-"+branchId+"@ghostclub.local";
   await client.query("INSERT INTO users(role,email,password_hash,full_name,designation,branch_id) VALUES('BRANCH_MANAGER',$1,$2,$3,'Branch Manager',$4)",
    [email,hashPassword(p.data.password),p.data.managerName,branchId]);
   await audit(client,req.user.sub,"BRANCH_CREATED","BRANCH",branchId);
   return branchId;
  });
  res.status(201).json({branchId:id,managerLogin:"branch-"+id+"@ghostclub.local",note:"Use manager contact + password at branch login."});
 }catch(e){if(e.code==="23505")return res.status(409).json({error:"Club name or manager contact already exists"});throw e;}
});

app.post("/api/branch/entry",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 try{
  const out=await transaction(async client=>{
   const m=(await client.query("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=$1 FOR UPDATE",[p.data.watermarkId])).rows[0];
   if(!m)throw Error("INVALID");if(m.coin_balance<100)throw Error("LOW");
   const active=await client.query("SELECT id FROM access_logs WHERE member_id=$1 AND exit_at IS NULL LIMIT 1",[m.id]);
   if(active.rowCount)throw Error("INSIDE");
   const balance=Number(m.coin_balance)-100,ref=randomCode("ENTRY");
   await client.query("UPDATE users SET coin_balance=$1 WHERE id=$2",[balance,m.id]);
   const access=await client.query("INSERT INTO access_logs(member_id,branch_id,entry_reference) VALUES($1,$2,$3) RETURNING id",[m.id,req.user.branchId,ref]);
   await client.query("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES($1,$2,'ENTRY',-100,$3,$4,$5)",[m.id,req.user.branchId,balance,ref,"Club entry"]);
   await audit(client,req.user.sub,"MEMBER_ENTRY","ACCESS_LOG",access.rows[0].id,{memberId:m.id});
   const updated=(await client.query("SELECT * FROM users WHERE id=$1",[m.id])).rows[0];
   return {member:safeUser(updated),accessId:access.rows[0].id};
  });
  res.json(out);
 }catch(e){const map={INVALID:[404,"Watermark not recognized"],INSIDE:[409,"Member is already inside"],LOW:[402,"Member needs at least 100 coins"]};const x=map[e.message]||[500,"Entry transaction failed"];res.status(x[0]).json({error:x[1]});}
});
app.post("/api/branch/exit",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=wm.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Watermark ID required"});
 const a=(await query("SELECT a.* FROM access_logs a JOIN users u ON u.id=a.member_id WHERE a.branch_id=$1 AND u.watermark_id=$2 AND a.exit_at IS NULL ORDER BY a.id DESC LIMIT 1",[req.user.branchId,p.data.watermarkId])).rows[0];
 if(!a)return res.status(404).json({error:"No active visit found at this branch"});
 await transaction(async client=>{await client.query("UPDATE access_logs SET exit_at=NOW() WHERE id=$1",[a.id]);await audit(client,req.user.sub,"MEMBER_EXIT","ACCESS_LOG",a.id);});
 res.json({message:"Exit recorded",exitAt:nowIso()});
});
app.post("/api/branch/pos",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid POS charge"});
 try{
  const out=await transaction(async client=>{
   const m=(await client.query("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=$1 FOR UPDATE",[p.data.watermarkId])).rows[0];
   if(!m)throw Error("INVALID");if(Number(m.coin_balance)<p.data.amount)throw Error("LOW");
   const balance=Number(m.coin_balance)-p.data.amount,ref=randomCode("POS");
   await client.query("UPDATE users SET coin_balance=$1 WHERE id=$2",[balance,m.id]);
   await client.query("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES($1,$2,'POS_DEBIT',$3,$4,$5,$6)",[m.id,req.user.branchId,-p.data.amount,balance,ref,p.data.note||"Club service"]);
   await audit(client,req.user.sub,"POS_DEBIT","WALLET",m.id,{amount:p.data.amount,reference:ref});
   return {balance,reference:ref};
  });
  res.json(out);
 }catch(e){res.status(e.message==="INVALID"?404:e.message==="LOW"?402:500).json({error:e.message==="INVALID"?"Watermark not recognized":e.message==="LOW"?"Insufficient coins":"POS transaction failed"});}
});
app.post("/api/branch/cash-topup",auth(["BRANCH_MANAGER"]),async(req,res)=>{
 const p=charge.safeParse(req.body);if(!p.success)return res.status(400).json({error:"Invalid cash top-up"});
 try{
  const out=await transaction(async client=>{
   const m=(await client.query("SELECT * FROM users WHERE role='MEMBER' AND watermark_id=$1 FOR UPDATE",[p.data.watermarkId])).rows[0];
   if(!m)throw Error("INVALID");
   const balance=Number(m.coin_balance)+p.data.amount,ref=randomCode("CASH");
   await client.query("UPDATE users SET coin_balance=$1 WHERE id=$2",[balance,m.id]);
   await client.query("INSERT INTO wallet_transactions(member_id,branch_id,type,amount,balance_after,reference,note) VALUES($1,$2,'CASH_TOPUP',$3,$4,$5,$6)",[m.id,req.user.branchId,p.data.amount,balance,ref,p.data.note||"Verified cash desk deposit"]);
   await audit(client,req.user.sub,"CASH_TOPUP","WALLET",m.id,{amount:p.data.amount,reference:ref});
   return {balance,receipt:ref};
  });
  res.json(out);
 }catch(e){res.status(e.message==="INVALID"?404:500).json({error:e.message==="INVALID"?"Watermark not recognized":"Cash top-up failed"});}
});
app.get("/api/member/wallet",auth(["MEMBER"]),async(req,res)=>{
 const [u,transactions]=await Promise.all([
  query("SELECT coin_balance FROM users WHERE id=$1",[req.user.sub]),
  query("SELECT * FROM wallet_transactions WHERE member_id=$1 ORDER BY id DESC LIMIT 100",[req.user.sub])
 ]);
 if(!u.rowCount)return res.status(404).json({error:"User not found"});
 res.json({balance:Number(u.rows[0].coin_balance),transactions:transactions.rows});
});
app.get("/api/member/card",auth(["MEMBER"]),async(req,res)=>{
 const u=(await query("SELECT * FROM users WHERE id=$1",[req.user.sub])).rows[0];
 if(!u)return res.status(404).json({error:"User not found"});
 res.json({memberName:u.full_name,designation:u.designation,serialId:u.serial_id,watermarkId:u.watermark_id,coinBalance:Number(u.coin_balance),cardText:"INVITE ONLY · PRIVATE VIP MEMBERSHIP"});
});

app.post("/api/member/payment-intent",auth(["MEMBER"]),async(req,res)=>{
 const p=paymentIntentSchema.safeParse(req.body);if(!p.success)return res.status(400).json({error:"amount, method and a unique idempotencyKey are required"});
 const reference=randomCode("PAY");
 const inserted=await query("INSERT INTO payment_intents(reference,member_id,method,amount,status,idempotency_key) VALUES($1,$2,$3,$4,'PENDING',$5) ON CONFLICT(idempotency_key) DO NOTHING RETURNING reference,status,amount,method",
  [reference,req.user.sub,p.data.method,p.data.amount,p.data.idempotencyKey]);
 if(!inserted.rowCount){
  const existing=await query("SELECT reference,status,amount,method FROM payment_intents WHERE idempotency_key=$1",[p.data.idempotencyKey]);
  return res.json({...existing.rows[0],replayed:true});
 }
 await transaction(client=>audit(client,req.user.sub,"PAYMENT_INTENT_CREATED","PAYMENT",null,{reference,...p.data}));
 res.status(201).json({reference,status:"PENDING",provider:"ghost-sandbox",message:"Sandbox intent created. Coins credit only after a valid signed confirmation event."});
});
app.post("/api/payments/sandbox/confirm",auth(["ADMIN"]),async(req,res)=>{
 if(process.env.NODE_ENV==="production"||process.env.PAYMENT_MODE!=="sandbox")return res.status(404).json({error:"Sandbox disabled"});
 const raw=JSON.stringify(req.body),signature=req.get("X-Ghost-Signature")||"",expected=paymentSignature(raw);
 if(signature.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.status(401).json({error:"Invalid payment signature"});
 const p=z.object({reference:z.string(),eventId:z.string().min(12),status:z.enum(["CONFIRMED","FAILED"])}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid sandbox event"});
 try{
  const result=await transaction(async client=>{
   const intent=(await client.query("SELECT * FROM payment_intents WHERE reference=$1 FOR UPDATE",[p.data.reference])).rows[0];
   if(!intent)throw Error("NOT_FOUND");
   const event=await client.query("INSERT INTO payment_events(intent_id,event_id,event_type,payload_hash,signature_valid) VALUES($1,$2,$3,$4,TRUE) ON CONFLICT(event_id) DO NOTHING RETURNING id",
    [intent.id,p.data.eventId,p.data.status,hashValue(raw)]);
   const current=async()=>Number((await client.query("SELECT coin_balance FROM users WHERE id=$1",[intent.member_id])).rows[0].coin_balance);
   if(!event.rowCount)return {replayed:true,status:intent.status,balance:await current()};
   if(intent.status!=="PENDING")return {replayed:false,status:intent.status,balance:await current()};
   if(p.data.status==="FAILED"){
    await client.query("UPDATE payment_intents SET status='FAILED' WHERE id=$1",[intent.id]);
    return {replayed:false,status:"FAILED",balance:await current()};
   }
   const u=(await client.query("SELECT coin_balance FROM users WHERE id=$1 FOR UPDATE",[intent.member_id])).rows[0];
   const balance=Number(u.coin_balance)+Number(intent.amount);
   await client.query("UPDATE users SET coin_balance=$1 WHERE id=$2",[balance,intent.member_id]);
   await client.query("INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES($1,'PAYMENT_TOPUP',$2,$3,$4,$5)",[intent.member_id,intent.amount,balance,intent.reference,"Ghost sandbox confirmed payment"]);
   await client.query("UPDATE payment_intents SET status='CONFIRMED',confirmed_at=NOW() WHERE id=$1",[intent.id]);
   await audit(client,req.user.sub,"PAYMENT_CONFIRMED","PAYMENT",intent.id,{reference:intent.reference,eventId:p.data.eventId});
   return {replayed:false,status:"CONFIRMED",balance};
  });
  res.json(result);
 }catch(e){res.status(e.message==="NOT_FOUND"?404:500).json({error:e.message==="NOT_FOUND"?"Payment intent not found":"Payment confirmation failed"});}
});

app.post("/api/assets",auth(["ADMIN","MEMBER"]),upload.single("asset"),async(req,res)=>{
 if(!req.file)return res.status(400).json({error:"PNG, JPEG or WebP image required"});
 const ext=req.file.mimetype.split("/")[1].replace("jpeg","jpg"),key="members/"+req.user.sub+"/"+crypto.randomUUID()+"."+ext;
 await putPrivateObject({key,body:req.file.buffer,contentType:req.file.mimetype});
 try{
  await query("INSERT INTO assets(owner_user_id,object_key,content_type,size_bytes) VALUES($1,$2,$3,$4)",[req.user.sub,key,req.file.mimetype,req.file.size]);
  res.status(201).json({objectKey:key,url:await signedPrivateObjectUrl(key)});
 }catch(error){await deletePrivateObject(key).catch(()=>{});throw error;}
});
app.get("/api/member/assets",auth(["MEMBER","ADMIN"]),async(req,res)=>{
 const row=(await query("SELECT * FROM asset_preferences WHERE user_id=$1",[req.user.sub])).rows[0]||{};
 const signed=async key=>key?signedPrivateObjectUrl(key):null;
 res.json({
  card_template_url:await signed(row.card_template_key),
  club_logo_url:await signed(row.club_logo_key),
  official_stamp_url:await signed(row.official_stamp_key)
 });
});
app.put("/api/member/assets",auth(["MEMBER","ADMIN"]),async(req,res)=>{
 const p=z.object({cardTemplateKey:z.string().max(500).optional(),clubLogoKey:z.string().max(500).optional(),officialStampKey:z.string().max(500).optional()}).safeParse(req.body);
 if(!p.success)return res.status(400).json({error:"Invalid asset preferences"});
 const keys=[p.data.cardTemplateKey,p.data.clubLogoKey,p.data.officialStampKey].filter(Boolean);
 if(keys.length){
  const owned=await query("SELECT object_key FROM assets WHERE owner_user_id=$1 AND object_key=ANY($2::text[])",[req.user.sub,keys]);
  if(owned.rowCount!==new Set(keys).size)return res.status(403).json({error:"One or more assets do not belong to this account"});
 }
 await query("INSERT INTO asset_preferences(user_id,card_template_key,club_logo_key,official_stamp_key) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET card_template_key=COALESCE(EXCLUDED.card_template_key,asset_preferences.card_template_key),club_logo_key=COALESCE(EXCLUDED.club_logo_key,asset_preferences.club_logo_key),official_stamp_key=COALESCE(EXCLUDED.official_stamp_key,asset_preferences.official_stamp_key),updated_at=NOW()",
  [req.user.sub,p.data.cardTemplateKey??null,p.data.clubLogoKey??null,p.data.officialStampKey??null]);
 res.json({saved:true});
});

app.use((req,res,next)=>{if(req.method==="GET"&&req.accepts("html"))return res.sendFile(path.join(publicDir,"index.html"));next();});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:"Internal server error"});});
app.listen(port,"0.0.0.0",()=>console.log("The Ghost Club listening on port "+port));
