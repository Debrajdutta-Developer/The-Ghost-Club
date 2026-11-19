import express from "express";
import { z } from "zod";
import { auth, hashPassword, signToken } from "../auth.js";
import { safeUser } from "../utils.js";
import { pgAdminLogin, pgMemberLogin, pgUserByTokenUserId } from "../pg-auth.js";
import { createMemberFromInvite, creditWelcomeCoins, findUserByWatermark } from "../repositories/pg-user-repository.js";
import {
  getUserWallet,
  listUserLedger,
  transferCoins,
  listOrganizationServices,
  createOrganizationService,
  redeemService,
  recordEntry,
  recordExit
} from "../repositories/pg-wallet-repository.js";
import { query } from "../db-pg.js";
import { getDashboard, createExpense, listExpenses } from "../repositories/pg-dashboard-repository.js";

const router = express.Router();
const pgMode = process.env.DB_DRIVER === "postgres" && Boolean(process.env.DATABASE_URL);
const login = z.object({ email:z.string().email(), password:z.string().min(8).max(128) });
const memberReg = z.object({
  inviteCode:z.string().min(8),
  email:z.string().email(),
  password:z.string().min(8).max(128),
  phone:z.string().min(5).max(30)
});

router.use((req,res,next) => {
  if (!pgMode) return next();
  next();
});

router.post("/api/auth/admin-login", async (req,res,next) => {
  if (!pgMode) return next();
  const p=login.safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"Invalid credentials format"});
  const result=await pgAdminLogin(p.data.email,p.data.password);
  if (!result) return res.status(401).json({error:"Invalid credentials"});
  return res.json(result);
});

router.post("/api/auth/member-login", async (req,res,next) => {
  if (!pgMode) return next();
  const p=login.safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"Invalid credentials format"});
  const result=await pgMemberLogin(p.data.email,p.data.password);
  if (!result) return res.status(401).json({error:"Invalid credentials"});
  return res.json(result);
});

router.post("/api/auth/member-register", async (req,res,next) => {
  if (!pgMode) return next();
  const p=memberReg.safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"Invalid registration details"});
  try {
    const user=await createMemberFromInvite({
      inviteCode:p.data.inviteCode,
      email:p.data.email,
      phone:p.data.phone,
      passwordHash:hashPassword(p.data.password)
    });
    const fresh=await creditWelcomeCoins(user.id);
    return res.status(201).json({token:signToken(fresh),user:safeUser(fresh)});
  } catch(e) {
    const status=e.code==="EMAIL_EXISTS"?409:e.code==="INVITE_INVALID"?400:500;
    return res.status(status).json({error:e.message});
  }
});

router.get("/api/me", auth(["ADMIN","BRANCH_MANAGER","MEMBER","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const user=await pgUserByTokenUserId(req.user.sub);
  if (!user) return res.status(404).json({error:"User not found"});
  return res.json({user:safeUser(user)});
});

router.get("/api/member/wallet", auth(["MEMBER"]), async (req,res,next) => {
  if (!pgMode) return next();
  const wallet=await getUserWallet(req.user.sub);
  const transactions=await listUserLedger(req.user.sub,100);
  return res.json({balance:wallet.balance,currency:wallet.currency,transactions});
});

router.post("/api/member/transfer", auth(["MEMBER","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({
    recipientUserId:z.coerce.bigint(),
    amountCoins:z.coerce.number().int().positive().max(1000000000),
    idempotencyKey:z.string().min(16).max(100)
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"recipientUserId, amountCoins and idempotencyKey are required"});
  try {
    const result=await transferCoins(req.user.sub,p.data.recipientUserId,p.data.amountCoins,p.data.idempotencyKey);
    return res.json(result);
  } catch(e) {
    const status={SELF_TRANSFER:400,INVALID_AMOUNT:400,USER_NOT_FOUND:404,INSUFFICIENT_COINS:402}[e.code]||500;
    return res.status(status).json({error:e.message});
  }
});

router.get("/api/member/card", auth(["MEMBER","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const {rows}=await query(
    `SELECT u.full_name,u.designation,u.serial_id,u.watermark_id,u.coin_balance,
            mc.card_tier,mc.card_number,mc.status,mc.expires_at,
            o.name AS organization_name,o.id AS organization_id
       FROM users u
       LEFT JOIN membership_cards mc ON mc.user_id=u.id AND mc.status='ACTIVE'
       LEFT JOIN organizations o ON o.id=mc.organization_id
      WHERE u.id=$1
      ORDER BY mc.issued_at DESC NULLS LAST
      LIMIT 1`,
    [req.user.sub]
  );
  if (!rows[0]) return res.status(404).json({error:"Card not found"});
  return res.json({
    memberName:rows[0].full_name,
    designation:rows[0].designation,
    serialId:rows[0].serial_id,
    watermarkId:rows[0].watermark_id,
    coinBalance:Number(rows[0].coin_balance||0),
    cardTier:rows[0].card_tier,
    cardNumber:rows[0].card_number,
    status:rows[0].status,
    expiresAt:rows[0].expires_at,
    organization:rows[0].organization_name ? {id:rows[0].organization_id,name:rows[0].organization_name} : null
  });
});

router.get("/api/org/:id/services", auth(["ADMIN","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const {rows:access}=await query(
    `SELECT 1 FROM organization_closure c
      JOIN organization_memberships m ON m.organization_id=c.ancestor_id
     WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE'
       AND m.membership_role IN ('OWNER','MANAGER','STAFF')`,
    [req.params.id,req.user.sub]
  );
  if (req.user.role!=="ADMIN" && !access.length) return res.status(403).json({error:"Organization access denied"});
  return res.json({services:await listOrganizationServices(req.params.id)});
});

router.post("/api/org/:id/services", auth(["ORG_OWNER","ORG_MANAGER"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({
    name:z.string().min(2).max(120),
    description:z.string().max(500).optional(),
    priceCoins:z.coerce.number().int().positive().max(1000000000)
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"Invalid service details"});
  try {
    const service=await createOrganizationService(req.user.sub,req.params.id,p.data);
    return res.status(201).json({service});
  } catch(e) {
    return res.status(e.code==="FORBIDDEN"?403:e.code==="23505"?409:500).json({error:e.message});
  }
});

router.post("/api/org/:id/services/redeem", auth(["ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({
    memberUserId:z.coerce.bigint(),
    serviceId:z.coerce.bigint(),
    idempotencyKey:z.string().min(16).max(100)
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"memberUserId, serviceId and idempotencyKey are required"});
  try {
    const result=await redeemService(req.user.sub,req.params.id,p.data.memberUserId,p.data.serviceId,p.data.idempotencyKey);
    return res.json(result);
  } catch(e) {
    const status={FORBIDDEN:403,SERVICE_NOT_FOUND:404,MEMBER_NOT_FOUND:404,INSUFFICIENT_COINS:402}[e.code]||500;
    return res.status(status).json({error:e.message});
  }
});

router.post("/api/org/:id/entry", auth(["ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({memberUserId:z.coerce.bigint(),entryCost:z.coerce.number().int().positive().max(100000)}).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"memberUserId and entryCost are required"});
  try {
    return res.json(await recordEntry(req.user.sub,req.params.id,p.data.memberUserId,p.data.entryCost));
  } catch(e) {
    const status={FORBIDDEN:403,ALREADY_INSIDE:409,MEMBER_NOT_FOUND:404,INSUFFICIENT_COINS:402}[e.code]||500;
    return res.status(status).json({error:e.message});
  }
});

router.post("/api/org/:id/exit", auth(["ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({memberUserId:z.coerce.bigint()}).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"memberUserId is required"});
  try {
    return res.json(await recordExit(req.user.sub,req.params.id,p.data.memberUserId));
  } catch(e) {
    return res.status(e.code==="FORBIDDEN"?403:e.code==="NO_ACTIVE_VISIT"?404:500).json({error:e.message});
  }
});

router.get("/api/admin/dashboard", auth(["ADMIN"]), async (req,res,next) => {
  if (!pgMode) return next();
  try { return res.json(await getDashboard(req.user.sub, req.user.role)); }
  catch(e) { return res.status(500).json({error:"Dashboard unavailable"}); }
});

router.get("/api/org/:id/dashboard", auth(["ADMIN","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  try {
    const result=await getDashboard(req.user.sub, req.user.role);
    if (req.user.role !== "ADMIN") {
      const {rows}=await query(
        "SELECT 1 FROM organization_closure c JOIN organization_memberships m ON m.organization_id=c.ancestor_id WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND m.membership_role IN ('OWNER','MANAGER','STAFF')",
        [req.params.id,req.user.sub]
      );
      if (!rows.length) return res.status(403).json({error:"Organization access denied"});
    }
    return res.json(result);
  } catch(e) { return res.status(500).json({error:"Dashboard unavailable"}); }
});

router.get("/api/org/:id/expenses", auth(["ADMIN","ORG_OWNER","ORG_MANAGER","ORG_STAFF"]), async (req,res,next) => {
  if (!pgMode) return next();
  try { return res.json({expenses:await listExpenses(req.user.sub,req.user.role,req.params.id)}); }
  catch(e) { return res.status(500).json({error:"Expenses unavailable"}); }
});

router.post("/api/org/:id/expenses", auth(["ORG_OWNER","ORG_MANAGER"]), async (req,res,next) => {
  if (!pgMode) return next();
  const p=z.object({
    amountMinor:z.coerce.number().int().positive().max(1000000000000),
    currency:z.string().length(3).transform(v=>v.toUpperCase()),
    category:z.string().min(2).max(80),
    description:z.string().max(500).optional(),
    occurredAt:z.string().datetime().optional()
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({error:"Invalid expense details"});
  try { return res.status(201).json({expense:await createExpense(req.user.sub,req.params.id,p.data)}); }
  catch(e) { return res.status(e.code==="FORBIDDEN"?403:500).json({error:e.message}); }
});

export default router;
