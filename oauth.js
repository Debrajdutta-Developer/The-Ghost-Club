import crypto from "node:crypto";
import { query, transaction, audit } from "./db.js";
import { hashValue } from "./utils.js";
import { hashPassword, signToken } from "./auth.js";

const GOOGLE_AUTH_URL="https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL="https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URL="https://www.googleapis.com/oauth2/v3/certs";
let jwksCache={expiresAt:0,keys:[]};

function b64url(value){return Buffer.from(value).toString("base64url");}
function decodeJson(value){return JSON.parse(Buffer.from(value,"base64url").toString("utf8"));}
function signState(payload){
 const body=b64url(JSON.stringify(payload));
 const mac=crypto.createHmac("sha256",process.env.JWT_SECRET||"development-secret-change-me").update(body).digest("base64url");
 return body+"."+mac;
}
function verifyState(state){
 const [body,mac]=String(state||"").split(".");
 if(!body||!mac)throw Error("Invalid OAuth state");
 const expected=crypto.createHmac("sha256",process.env.JWT_SECRET||"development-secret-change-me").update(body).digest("base64url");
 if(mac.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(mac),Buffer.from(expected)))throw Error("Invalid OAuth state");
 const payload=decodeJson(body);
 if(!payload.exp||payload.exp<Math.floor(Date.now()/1000))throw Error("OAuth state expired");
 return payload;
}
function parseCookies(req){
 const result={};
 for(const part of String(req.headers.cookie||"").split(";")){
  const i=part.indexOf("=");
  if(i<1)continue;
  const name=part.slice(0,i).trim(),raw=part.slice(i+1).trim();
  try{result[name]=decodeURIComponent(raw);}catch{result[name]=raw;}
 }
 return result;
}
async function googleKeys(){
 if(Date.now()<jwksCache.expiresAt&&jwksCache.keys.length)return jwksCache.keys;
 const response=await fetch(GOOGLE_JWKS_URL,{signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error("Unable to load Google signing keys");
 const data=await response.json();
 jwksCache={keys:data.keys||[],expiresAt:Date.now()+60*60*1000};
 return jwksCache.keys;
}
async function verifyGoogleIdToken(idToken){
 const [h,p,s]=String(idToken||"").split(".");
 if(!h||!p||!s)throw Error("Malformed Google ID token");
 const header=decodeJson(h),payload=decodeJson(p);
 if(header.alg!=="RS256")throw Error("Unsupported Google token algorithm");
 const key=(await googleKeys()).find(k=>k.kid===header.kid);
 if(!key)throw Error("Google signing key not found");
 const verifier=crypto.createVerify("RSA-SHA256");
 verifier.update(h+"."+p);verifier.end();
 if(!verifier.verify(crypto.createPublicKey({key,format:"jwk"}),Buffer.from(s,"base64url")))throw Error("Invalid Google ID token signature");
 if(payload.iss!=="https://accounts.google.com"&&payload.iss!=="accounts.google.com")throw Error("Invalid Google issuer");
 if(payload.aud!==process.env.GOOGLE_CLIENT_ID)throw Error("Invalid Google audience");
 if(!payload.email||payload.email_verified!==true)throw Error("Google email is not verified");
 if(payload.exp<Math.floor(Date.now()/1000))throw Error("Google ID token expired");
 return payload;
}
export function googleStart(req,res){
 const clientId=process.env.GOOGLE_CLIENT_ID,redirectUri=process.env.GOOGLE_REDIRECT_URI;
 if(!clientId||!redirectUri)return res.status(503).send("Google OAuth is not configured");
 const inviteCode=String(req.query.inviteCode||"").trim().toUpperCase();
 const state=signState({inviteCode:inviteCode||null,exp:Math.floor(Date.now()/1000)+600,nonce:crypto.randomBytes(16).toString("hex")});
 res.setHeader("Set-Cookie","ghost_oauth_state="+encodeURIComponent(state)+"; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600");
 res.setHeader("Cache-Control","no-store");
 const params=new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:"code",scope:"openid email profile",access_type:"offline",prompt:"select_account",state});
 res.redirect(GOOGLE_AUTH_URL+"?"+params);
}
export async function googleCallback(req,res){
 let stage="callback_received";
 try{
  const state=String(req.query.state||"");
  const cookies=parseCookies(req),cookieState=cookies.ghost_oauth_state;
  stage="state_cookie_validation";
  if(!cookieState||cookieState!==state)throw Error("OAuth state mismatch");
  const stateData=verifyState(state),code=String(req.query.code||"");
  if(!code)throw Error("Google authorization code missing");

  stage="google_token_exchange";
  const tokenResponse=await fetch(GOOGLE_TOKEN_URL,{
   method:"POST",
   headers:{"Content-Type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({
    code,
    client_id:process.env.GOOGLE_CLIENT_ID||"",
    client_secret:process.env.GOOGLE_CLIENT_SECRET||"",
    redirect_uri:process.env.GOOGLE_REDIRECT_URI||"",
    grant_type:"authorization_code"
   }),
   signal:AbortSignal.timeout(15000)
  });
  const tokenData=await tokenResponse.json().catch(()=>({}));
  if(!tokenResponse.ok||!tokenData.id_token){
   const reason=String(tokenData.error||"token_response_invalid").slice(0,80);
   const error=new Error("Google token exchange rejected: "+reason);
   error.code=reason;
   error.status=tokenResponse.status;
   throw error;
  }

  stage="google_id_token_verification";
  const googleUser=await verifyGoogleIdToken(tokenData.id_token);
  const email=String(googleUser.email||"").toLowerCase();

  stage="database_user_lookup";
  const existing=await query("SELECT * FROM users WHERE email=$1",[email]);
  let user=existing.rows[0];

  if(!user){
   stage="invite_validation";
   if(!stateData.inviteCode)return res.status(403).send("This Google account is not registered. An active Ghost Club invitation is required for first-time membership.");
   const invite=(await query("SELECT * FROM invites WHERE code_hash=$1 AND redeemed_at IS NULL AND expires_at>NOW()",[hashValue(stateData.inviteCode)])).rows[0];
   if(!invite)return res.status(403).send("Invite code is invalid, expired, or already redeemed.");

   stage="member_creation";
   user=await transaction(async client=>{
    const serial="GHOST-"+crypto.randomBytes(4).toString("hex").toUpperCase();
    const created=await client.query("INSERT INTO users(role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash) VALUES('MEMBER',$1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",[email,invite.contact,hashPassword(crypto.randomBytes(32).toString("base64url")),invite.full_name,invite.designation,serial,invite.watermark_id,hashValue(invite.watermark_id)]);
    await client.query("UPDATE invites SET redeemed_at=NOW() WHERE id=$1",[invite.id]);
    await audit(client,null,"INVITE_REDEEMED","INVITE",invite.id,{memberId:created.rows[0].id,provider:"google"});
    return created.rows[0];
   });
  }

  stage="account_authorization";
  const configuredAdmin=String(process.env.ADMIN_EMAIL||"").trim().toLowerCase();
  if(user.role==="ADMIN"&&(!configuredAdmin||email!==configuredAdmin))return res.status(403).send("This administrator account is not authorised for Google sign-in.");
  if(user.role!=="MEMBER"&&user.role!=="ADMIN")return res.status(403).send("This Google account is not authorised for club access.");

  stage="session_creation";
  const token=signToken(user,"8h"),frontend=process.env.FRONTEND_URL||`${req.protocol}://${req.get("host")}`;
  res.setHeader("Set-Cookie","ghost_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
  res.setHeader("Cache-Control","no-store");
  res.redirect(frontend+"/?oauth_token="+encodeURIComponent(token));
 }catch(error){
  console.error("[oauth] callback failed",{
   stage,
   message:String(error?.message||"Unknown error").slice(0,180),
   code:error?.code?String(error.code).slice(0,80):null,
   status:Number.isInteger(error?.status)?error.status:null
  });
  res.setHeader("Cache-Control","no-store");
  return res.status(400).send("Google sign-in failed at stage: "+stage+". Please retry or contact the administrator.");
 }
}
