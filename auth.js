import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { db } from "./db.js";
dotenv.config();

const secret=process.env.JWT_SECRET||"development-secret-change-me";
const issuer="the-ghost-club";
const sessionHours=Number(process.env.SESSION_HOURS||8);

async function createSession(userId){
 const sessionId=crypto.randomBytes(24).toString("hex");
 const expiresAt=new Date(Date.now()+sessionHours*60*60*1000).toISOString();
 await db.prepare("INSERT INTO sessions(session_id,user_id,expires_at) VALUES(?,?,?)").run(sessionId,userId,expiresAt);
 return {sessionId,expiresAt};
}
export async function signToken(user){
 const s=await createSession(user.id);
 return jwt.sign({sub:String(user.id),role:user.role,branchId:user.branch_id??null,sid:s.sessionId},secret,{expiresIn:sessionHours+"h",issuer});
}
export async function revokeSession(sessionId){
 if(!sessionId)return;
 await db.prepare("UPDATE sessions SET revoked_at=NOW() WHERE session_id=? AND revoked_at IS NULL").run(sessionId);
}
export async function revokeAllUserSessions(userId){
 await db.prepare("UPDATE sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL").run(userId);
}
export function hashPassword(p){return bcrypt.hashSync(p,12);}
export function verifyPassword(p,h){return bcrypt.compareSync(p,h);}
export function auth(roles=[]){
 return async(req,res,next)=>{
  const h=req.headers.authorization||"";
  const token=h.startsWith("Bearer ")?h.slice(7):null;
  if(!token)return res.status(401).json({error:"Authentication required"});
  try{
   const p=jwt.verify(token,secret,{issuer});
   const s=await db.prepare("SELECT session_id FROM sessions WHERE session_id=? AND user_id=? AND revoked_at IS NULL AND expires_at>NOW()").get(p.sid,p.sub);
   if(!s)return res.status(401).json({error:"Session expired or revoked"});
   const u=await db.prepare("SELECT id,role,status,branch_id FROM users WHERE id=?").get(p.sub);
   if(!u||u.status!=="ACTIVE"||u.role!==p.role)return res.status(401).json({error:"Account session is no longer active"});
   if(roles.length&&!roles.includes(u.role))return res.status(403).json({error:"Insufficient permissions"});
   await db.prepare("UPDATE sessions SET last_seen_at=NOW() WHERE session_id=?").run(p.sid);
   req.user={...p,role:u.role,branchId:u.branch_id??null};
   return next();
  }catch{return res.status(401).json({error:"Invalid or expired session"})}
 };
}