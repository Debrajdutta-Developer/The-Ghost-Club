import express from "express";
import crypto from "node:crypto";
import {auth} from "../../auth.js";
import {cardDb,requireCardDb} from "../../db/postgres.js";
import {getIssuerAdapter} from "./sandbox-issuer.js";

const router=express.Router();

router.get("/member/payment-card",requireCardDb,auth(["MEMBER"]),async(req,res)=>{
 try {
  const q=await cardDb.query(`SELECT p.id,p.product_type,p.card_network,p.card_status,p.environment,p.card_last4,p.currency,p.created_at,
   c.online_enabled,c.pos_enabled,c.atm_enabled,c.international_enabled
   FROM card_profiles p LEFT JOIN card_controls c ON c.card_profile_id=p.id WHERE p.user_id=$1`,[String(req.user.sub)]);
  if(!q.rowCount)return res.json({card:null});
  const r=q.rows[0];
  return res.json({card:{id:r.id,productType:r.product_type,network:r.card_network,status:r.card_status,
   environment:r.environment,last4:r.card_last4,currency:r.currency,createdAt:r.created_at,
   controls:{online:r.online_enabled,pos:r.pos_enabled,atm:r.atm_enabled,international:r.international_enabled}}});
 } catch(e){console.error("card read failed",e);return res.status(500).json({error:"Unable to load card profile"});}
});

router.post("/member/payment-card/sandbox-issue",requireCardDb,auth(["MEMBER"]),async(req,res)=>{
 if(process.env.NODE_ENV==="production"||(process.env.CARD_ISSUER_MODE||"sandbox")!=="sandbox")
  return res.status(404).json({error:"Sandbox card issuance disabled"});
 const client=await cardDb.connect();
 try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[String(req.user.sub)]);
  const old=await client.query("SELECT id,card_status,environment FROM card_profiles WHERE user_id=$1 FOR UPDATE",[String(req.user.sub)]);
  if(old.rowCount){await client.query("COMMIT");return res.json({card:old.rows[0],existing:true,sandbox:true});}
  const issued=await getIssuerAdapter().issueDebitCard({userId:String(req.user.sub)});
  const id=crypto.randomUUID();
  await client.query(`INSERT INTO card_profiles(id,user_id,issuer_code,issuer_customer_ref,issuer_card_ref,product_type,
   card_network,card_status,environment,card_last4,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
   [id,String(req.user.sub),issued.issuerCode,issued.issuerCustomerRef,issued.issuerCardRef,issued.productType,
    issued.cardNetwork,issued.cardStatus,issued.environment,issued.cardLast4,issued.currency]);
  await client.query("INSERT INTO card_controls(card_profile_id) VALUES($1)",[id]);
  await client.query(`INSERT INTO card_audit_events(id,actor_user_id,card_profile_id,action,metadata)
   VALUES($1,$2,$3,'SANDBOX_CARD_ISSUED',$4::jsonb)`,
   [crypto.randomUUID(),String(req.user.sub),id,JSON.stringify({environment:"SANDBOX"})]);
  await client.query("COMMIT");
  return res.status(201).json({card:{id,productType:"DEBIT",status:issued.cardStatus,environment:"SANDBOX",network:"SANDBOX"},
   notice:"Demo only. This is not a payment card and cannot be used at merchants or ATMs."});
 } catch(e){await client.query("ROLLBACK");console.error("sandbox issue failed",e);return res.status(500).json({error:"Unable to create sandbox card"});}
 finally{client.release();}
});

router.patch("/member/payment-card/controls",requireCardDb,auth(["MEMBER"]),async(req,res)=>{
 const columns={online:"online_enabled",pos:"pos_enabled",atm:"atm_enabled",international:"international_enabled"};
 if(!req.body||typeof req.body!=="object"||Array.isArray(req.body)||!Object.keys(req.body).length||
  Object.keys(req.body).some(k=>!columns[k])||Object.values(req.body).some(v=>typeof v!=="boolean"))
  return res.status(400).json({error:"Provide one or more boolean card controls"});
 try{
  const p=await cardDb.query("SELECT id FROM card_profiles WHERE user_id=$1",[String(req.user.sub)]);
  if(!p.rowCount)return res.status(404).json({error:"Card profile not found"});
  const entries=Object.entries(req.body),set=entries.map(([k],i)=>columns[k]+"=$"+(i+2)).join(",");
  const values=[p.rows[0].id,...entries.map(([,v])=>v)];
  const q=await cardDb.query("UPDATE card_controls SET "+set+",updated_at=NOW() WHERE card_profile_id=$1 RETURNING *",values);
  await cardDb.query(`INSERT INTO card_audit_events(id,actor_user_id,card_profile_id,action,metadata)
   VALUES($1,$2,$3,'SANDBOX_CONTROLS_UPDATED',$4::jsonb)`,
   [crypto.randomUUID(),String(req.user.sub),p.rows[0].id,JSON.stringify(req.body)]);
  const r=q.rows[0];
  return res.json({controls:{online:r.online_enabled,pos:r.pos_enabled,atm:r.atm_enabled,international:r.international_enabled},
   environment:"SANDBOX",notice:"Demo controls only. They do not control a real card."});
 }catch(e){console.error("card controls failed",e);return res.status(500).json({error:"Unable to update card controls"});}
});

router.get("/member/payment-card/transactions",requireCardDb,auth(["MEMBER"]),async(req,res)=>{
 try{
  const q=await cardDb.query(`SELECT t.id,t.amount_minor,t.currency,t.merchant_label,t.channel,t.transaction_status,t.source,t.occurred_at
   FROM card_transactions t JOIN card_profiles p ON p.id=t.card_profile_id
   WHERE p.user_id=$1 ORDER BY t.occurred_at DESC LIMIT 50`,[String(req.user.sub)]);
  return res.json({transactions:q.rows});
 }catch(e){console.error("card transactions failed",e);return res.status(500).json({error:"Unable to load card transactions"});}
});

export default router;
