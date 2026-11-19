import crypto from "node:crypto";
import { query, transaction } from "../db-pg.js";
import { ensureUserWallet } from "./pg-user-repository.js";
import { randomCode } from "../utils.js";

function fail(message, code) {
  const e = new Error(message);
  e.code = code;
  throw e;
}

function currencyMinorPerCoin(currency) {
  return currency === "JPY" ? 1 : 100;
}

async function syncUserBalance(client, userId, balance) {
  await client.query("UPDATE users SET coin_balance=$1 WHERE id=$2", [balance, userId]);
}

export async function getUserWallet(userId) {
  return transaction(async client => {
    const wallet = await ensureUserWallet(userId, client);
    const user = await client.query("SELECT coin_balance FROM users WHERE id=$1", [userId]);
    return { walletId: wallet.id, balance: Number(user.rows[0]?.coin_balance || wallet.coin_balance || 0), currency: wallet.currency };
  });
}

export async function listUserLedger(userId, limit=100) {
  const wallet = await getUserWallet(userId);
  const { rows } = await query(
    `SELECT id, transaction_group_id, entry_type, amount_coins, direction,
            balance_after, reference, related_organization_id, metadata, created_at
       FROM wallet_ledger
      WHERE wallet_account_id=$1
      ORDER BY id DESC
      LIMIT $2`,
    [wallet.walletId, Math.min(Math.max(Number(limit) || 100, 1), 200)]
  );
  return rows;
}

export async function transferCoins(senderUserId, recipientUserId, amount, idempotencyKey) {
  if (String(senderUserId) === String(recipientUserId)) fail("Sender and recipient must be different", "SELF_TRANSFER");
  if (!Number.isSafeInteger(amount) || amount <= 0) fail("Amount must be a positive whole number", "INVALID_AMOUNT");

  return transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [idempotencyKey]);
    const replay = await client.query(
      "SELECT * FROM coin_transfers WHERE idempotency_key=$1 LIMIT 1 FOR UPDATE",
      [idempotencyKey]
    );
    if (replay.rowCount) return { ...replay.rows[0], replayed: true };

    const users = await client.query(
      "SELECT id, role, coin_balance FROM users WHERE id IN ($1,$2) FOR UPDATE",
      [senderUserId, recipientUserId]
    );
    if (users.rowCount !== 2) fail("Sender or recipient not found", "USER_NOT_FOUND");

    const sender = users.rows.find(u => String(u.id) === String(senderUserId));
    const recipient = users.rows.find(u => String(u.id) === String(recipientUserId));
    if (!sender || !recipient) fail("Sender or recipient not found", "USER_NOT_FOUND");
    if (Number(sender.coin_balance) < amount) fail("Insufficient coins", "INSUFFICIENT_COINS");

    const senderWallet = await ensureUserWallet(senderUserId, client);
    const recipientWallet = await ensureUserWallet(recipientUserId, client);
    const groupId = crypto.randomUUID();
    const senderBalance = Number(sender.coin_balance) - amount;
    const recipientBalance = Number(recipient.coin_balance) + amount;
    const reference = randomCode("TRANSFER");

    await client.query(
      `INSERT INTO coin_transfers
       (transaction_group_id,sender_wallet_id,recipient_wallet_id,amount_coins,status,idempotency_key,completed_at)
       VALUES($1,$2,$3,$4,'COMPLETED',$5,now())`,
      [groupId, senderWallet.id, recipientWallet.id, amount, idempotencyKey]
    );
    await syncUserBalance(client, senderUserId, senderBalance);
    await syncUserBalance(client, recipientUserId, recipientBalance);
    await client.query("UPDATE wallet_accounts SET coin_balance=$1 WHERE id=$2", [senderBalance, senderWallet.id]);
    await client.query("UPDATE wallet_accounts SET coin_balance=$1 WHERE id=$2", [recipientBalance, recipientWallet.id]);

    await client.query(
      `INSERT INTO wallet_ledger
       (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,created_by_user_id,metadata)
       VALUES($1,$2,'DEBIT',$3,-1,$4,$5,$6,$7::jsonb)`,
      [senderWallet.id, groupId, amount, senderBalance, reference+"-S", senderUserId,
       JSON.stringify({ type:"COIN_TRANSFER", recipientUserId:String(recipientUserId) })]
    );
    await client.query(
      `INSERT INTO wallet_ledger
       (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,created_by_user_id,metadata)
       VALUES($1,$2,'CREDIT',$3,1,$4,$5,$6,$7::jsonb)`,
      [recipientWallet.id, groupId, amount, recipientBalance, reference+"-R", senderUserId,
       JSON.stringify({ type:"COIN_TRANSFER", senderUserId:String(senderUserId) })]
    );
    return { status:"COMPLETED", transactionGroupId:groupId, amountCoins:amount, senderBalance, recipientBalance, reference };
  });
}

export async function listOrganizationServices(organizationId) {
  const { rows } = await query(
    "SELECT id,name,description,price_coins,active,created_at FROM organization_services WHERE organization_id=$1 ORDER BY id DESC",
    [organizationId]
  );
  return rows;
}

export async function createOrganizationService(userId, organizationId, input) {
  const access = await query(
    `SELECT 1 FROM organization_memberships
      WHERE organization_id=$1 AND user_id=$2 AND status='ACTIVE'
        AND membership_role IN ('OWNER','MANAGER')`,
    [organizationId, userId]
  );
  if (!access.rowCount) fail("Organization access denied", "FORBIDDEN");
  const { rows } = await query(
    `INSERT INTO organization_services
      (organization_id,name,description,price_coins,created_by_user_id)
      VALUES($1,$2,$3,$4,$5)
      RETURNING id,name,description,price_coins,active,created_at`,
    [organizationId, input.name.trim(), input.description?.trim() || null, input.priceCoins, userId]
  );
  return rows[0];
}

export async function redeemService(actorUserId, organizationId, memberUserId, serviceId, idempotencyKey) {
  return transaction(async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [idempotencyKey]);
    const replay = await client.query(
      "SELECT * FROM service_redemptions WHERE idempotency_key=$1 LIMIT 1",
      [idempotencyKey]
    );
    if (replay.rowCount) return { ...replay.rows[0], replayed:true };

    const access = await client.query(
      `SELECT 1 FROM organization_closure c
        JOIN organization_memberships m ON m.organization_id=c.ancestor_id
       WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE'
         AND m.membership_role IN ('OWNER','MANAGER','STAFF')`,
      [organizationId, actorUserId]
    );
    if (!access.rowCount) fail("Organization access denied", "FORBIDDEN");

    const service = await client.query(
      "SELECT s.*, o.base_currency FROM organization_services s JOIN organizations o ON o.id=s.organization_id WHERE s.id=$1 AND s.organization_id=$2 AND s.active=TRUE FOR UPDATE",
      [serviceId, organizationId]
    );
    if (!service.rowCount) fail("Service not found or inactive", "SERVICE_NOT_FOUND");

    const member = await client.query("SELECT id,coin_balance FROM users WHERE id=$1 AND role='MEMBER' FOR UPDATE", [memberUserId]);
    if (!member.rowCount) fail("Member account not found", "MEMBER_NOT_FOUND");

    const price = Number(service.rows[0].price_coins);
    const balance = Number(member.rows[0].coin_balance);
    if (balance < price) fail("Insufficient coins", "INSUFFICIENT_COINS");

    const currency = service.rows[0].base_currency;
    const minorPerCoin = currencyMinorPerCoin(currency);
    const grossMinor = price * minorPerCoin;
    const commissionMinor = Math.floor(grossMinor * 300 / 10000);
    const groupId = crypto.randomUUID();
    const reference = randomCode("SERVICE");

    const memberWallet = await ensureUserWallet(memberUserId, client);
    const nextBalance = balance - price;

    await syncUserBalance(client, memberUserId, nextBalance);
    await client.query("UPDATE wallet_accounts SET coin_balance=$1 WHERE id=$2", [nextBalance, memberWallet.id]);

    await client.query(
      `INSERT INTO wallet_ledger
       (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,related_organization_id,created_by_user_id,metadata)
       VALUES($1,$2,'SERVICE_REDEMPTION',$3,-1,$4,$5,$6,$7,$8::jsonb)`,
      [memberWallet.id, groupId, price, nextBalance, reference, organizationId, actorUserId,
       JSON.stringify({ serviceId:String(serviceId), currency, grossAmountMinor:grossMinor })]
    );

    await client.query(
      `INSERT INTO service_redemptions
       (organization_id,member_user_id,service_id,amount_coins,gross_amount_minor,currency,transaction_group_id,reference,created_by_user_id,idempotency_key)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [organizationId,memberUserId,serviceId,price,grossMinor,currency,groupId,reference,actorUserId,idempotencyKey]
    );

    await client.query(
      `INSERT INTO platform_commissions
       (organization_id,transaction_group_id,gross_amount_minor,commission_bps,commission_amount_minor,currency,status)
       VALUES($1,$2,$3,300,$4,$5,'EARNED')`,
      [organizationId,groupId,grossMinor,commissionMinor,currency]
    );

    return { status:"COMPLETED", reference, serviceId, amountCoins:price, balance:nextBalance, currency, grossAmountMinor:grossMinor, commissionAmountMinor:commissionMinor };
  });
}

export async function recordEntry(userId, organizationId, memberUserId, entryCost=100) {
  return transaction(async client => {
    const access = await client.query(
      `SELECT 1 FROM organization_closure c
        JOIN organization_memberships m ON m.organization_id=c.ancestor_id
       WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE'
         AND m.membership_role IN ('OWNER','MANAGER','STAFF')`,
      [organizationId,userId]
    );
    if (!access.rowCount) fail("Organization access denied", "FORBIDDEN");

    const active = await client.query(
      "SELECT id FROM organization_access_logs WHERE member_user_id=$1 AND exit_at IS NULL LIMIT 1 FOR UPDATE",
      [memberUserId]
    );
    if (active.rowCount) fail("Member is already inside", "ALREADY_INSIDE");

    const member = await client.query("SELECT id,coin_balance FROM users WHERE id=$1 AND role='MEMBER' FOR UPDATE", [memberUserId]);
    if (!member.rowCount) fail("Member not found", "MEMBER_NOT_FOUND");

    const balance = Number(member.rows[0].coin_balance);
    if (balance < entryCost) fail("Member needs at least " + entryCost + " coins", "INSUFFICIENT_COINS");
    const nextBalance = balance - entryCost;
    const wallet = await ensureUserWallet(memberUserId, client);
    const groupId = crypto.randomUUID();
    const reference = randomCode("ENTRY");

    await syncUserBalance(client, memberUserId, nextBalance);
    await client.query("UPDATE wallet_accounts SET coin_balance=$1 WHERE id=$2", [nextBalance,wallet.id]);
    await client.query(
      `INSERT INTO wallet_ledger
       (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,related_organization_id,created_by_user_id,metadata)
       VALUES($1,$2,'DEBIT',$3,-1,$4,$5,$6,$7,$8::jsonb)`,
      [wallet.id,groupId,entryCost,nextBalance,reference,organizationId,userId,JSON.stringify({ reason:"CLUB_ENTRY" })]
    );
    const accessLog = await client.query(
      `INSERT INTO organization_access_logs
       (organization_id,member_user_id,entry_reference,entry_coin_cost,created_by_user_id)
       VALUES($1,$2,$3,$4,$5) RETURNING id,entry_at`,
      [organizationId,memberUserId,reference,entryCost,userId]
    );
    return { accessId:accessLog.rows[0].id, entryAt:accessLog.rows[0].entry_at, reference, balance:nextBalance };
  });
}

export async function recordExit(userId, organizationId, memberUserId) {
  const access = await query(
    `SELECT 1 FROM organization_closure c
      JOIN organization_memberships m ON m.organization_id=c.ancestor_id
     WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE'
       AND m.membership_role IN ('OWNER','MANAGER','STAFF')`,
    [organizationId,userId]
  );
  if (!access.rowCount) fail("Organization access denied", "FORBIDDEN");

  const { rows } = await query(
    `UPDATE organization_access_logs
        SET exit_at=now()
      WHERE id=(
        SELECT id FROM organization_access_logs
         WHERE organization_id=$1 AND member_user_id=$2 AND exit_at IS NULL
         ORDER BY id DESC LIMIT 1
      )
      RETURNING id,entry_at,exit_at`,
    [organizationId,memberUserId]
  );
  if (!rows[0]) fail("No active visit found at this organization", "NO_ACTIVE_VISIT");
  return rows[0];
}
