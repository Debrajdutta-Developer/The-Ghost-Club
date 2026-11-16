import jwt from "jsonwebtoken";import bcrypt from "bcryptjs";import dotenv from "dotenv";dotenv.config();
const secret=process.env.JWT_SECRET||"development-secret-change-me";
export function signToken(user,expiresIn="8h"){return jwt.sign({sub:String(user.id),role:user.role,email:String(user.email||"").toLowerCase(),branchId:user.branch_id??null},secret,{expiresIn,issuer:"the-ghost-club"});}
export function hashPassword(p){return bcrypt.hashSync(p,12);}
export function verifyPassword(p,h){return bcrypt.compareSync(p,h);}
export function auth(roles=[]){return(req,res,next)=>{const h=req.headers.authorization||"";const token=h.startsWith("Bearer ")?h.slice(7):null;if(!token)return res.status(401).json({error:"Authentication required"});try{const p=jwt.verify(token,secret,{issuer:"the-ghost-club"});if(roles.length&&!roles.includes(p.role))return res.status(403).json({error:"Insufficient permissions"});if(p.role==="ADMIN"&&String(p.email||"").toLowerCase()!==String(process.env.ADMIN_EMAIL||"").trim().toLowerCase())return res.status(403).json({error:"Administrator account is not authorised"});req.user=p;next()}catch{return res.status(401).json({error:"Invalid or expired session"})}}}
