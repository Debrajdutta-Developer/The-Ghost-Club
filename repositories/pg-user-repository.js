import crypto from "node:crypto";
import { query, transaction } from "../db-pg.js";
import { hashValue, randomCode } from "../utils.js";

function mapUser(row) {
  return row ? {
    id: row.id,
    role: row.role,
    email: row.email,
    phone: row.phone,
    password_hash: row.password_hash,
    full_name: row.full_name,
    designation: row.designation,
    serial_id: row.serial_id,
    watermark_id: row.watermark_id,
    watermark_hash: row.watermark_hash,
    coin_balance: Number(row.coin_balance || 0),
    welcome_credited: Boolean(row.welcome_credited),
    created_at: row.created_at
  } : null;
}

export async function findUserByEmailAndRole(email, role) {
  const { rows } = await query(
    "SELECT * FROM users WHERE email = $1 AND role = $2 LIMIT 1",
    [email.toLowerCase(), role]
  );
  return mapUser(rows[0]);
}

export async function findUserById(id) {
  const { rows } = await query("SELECT * FROM users WHERE id = $1 LIMIT 1", [id]);
  return mapUser(rows[0]);
}

export async function findUserByWatermark(watermarkId) {
  const { rows } = await query(
    "SELECT * FROM users WHERE role = 'MEMBER' AND watermark_id = $1 LIMIT 1",
    [watermarkId]
  );
  return mapUser(rows[0]);
}

export async function createMemberFromInvite({
  inviteCode,
  email,
  phone,
  passwordHash,
  fullName,
  designation,
  watermarkId
}) {
  const serialId = "GHOST-" + randomCode("SERIAL").slice(-8);
  const resolvedWatermark = watermarkId || null;
  const watermarkHash = resolvedWatermark ? hashValue(resolvedWatermark) : null;

  return transaction(async (client) => {
    const existing = await client.query(
      "SELECT id FROM users WHERE email = $1 LIMIT 1",
      [email.toLowerCase()]
    );
    if (existing.rowCount) {
      const error = new Error("Email already registered");
      error.code = "EMAIL_EXISTS";
      throw error;
    }

    const invite = await client.query(
      "SELECT id, full_name, designation, watermark_id FROM invites_pg WHERE code_hash = $1 AND redeemed_at IS NULL AND expires_at > now() FOR UPDATE",
      [hashValue(inviteCode.trim().toUpperCase())]
    );
    if (!invite.rowCount) {
      const error = new Error("Invite code is invalid, expired, or already redeemed");
      error.code = "INVITE_INVALID";
      throw error;
    }

    const i = invite.rows[0];
    const finalWatermark = resolvedWatermark || i.watermark_id;
    const finalWatermarkHash = hashValue(finalWatermark);
    const user = await client.query(
      `INSERT INTO users
        (role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash)
       VALUES ('MEMBER',$1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [email.toLowerCase(), phone, passwordHash, fullName || i.full_name,
       designation || i.designation, serialId, finalWatermark, finalWatermarkHash]
    );

    await client.query(
      "UPDATE invites_pg SET redeemed_at = now() WHERE id = $1",
      [i.id]
    );

    return mapUser(user.rows[0]);
  });
}

export async function ensureUserWallet(userId, client = null) {
  const run = client || { query };
  const existing = await run.query(
    "SELECT id, coin_balance FROM wallet_accounts WHERE owner_user_id = $1 LIMIT 1",
    [userId]
  );
  if (existing.rowCount) return existing.rows[0];

  const created = await run.query(
    "INSERT INTO wallet_accounts(owner_user_id,currency) VALUES($1,'INR') RETURNING id, coin_balance",
    [userId]
  );
  return created.rows[0];
}

export async function creditWelcomeCoins(userId) {
  return transaction(async (client) => {
    const user = await client.query(
      "SELECT id, coin_balance, welcome_credited FROM users WHERE id = $1 FOR UPDATE",
      [userId]
    );
    if (!user.rowCount) return null;
    if (user.rows[0].welcome_credited) return mapUser(user.rows[0]);

    const wallet = await ensureUserWallet(userId, client);
    const balance = Number(wallet.coin_balance) + 300;
    const groupId = crypto.randomUUID();
    const reference = randomCode("WELCOME");

    await client.query(
      "UPDATE users SET coin_balance = $1, welcome_credited = TRUE WHERE id = $2",
      [balance, userId]
    );
    await client.query(
      "UPDATE wallet_accounts SET coin_balance = $1 WHERE id = $2",
      [balance, wallet.id]
    );
    await client.query(
      `INSERT INTO wallet_ledger
       (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,created_by_user_id,metadata)
       VALUES($1,$2,'CREDIT',300,1,$3,$4,$5,$6::jsonb)`,
      [wallet.id, groupId, balance, reference, userId, JSON.stringify({ reason: "WELCOME_CREDIT" })]
    );

    const fresh = await client.query("SELECT * FROM users WHERE id = $1", [userId]);
    return mapUser(fresh.rows[0]);
  });
}

export async function listOrganizationTree() {
  const { rows } = await query(
    `SELECT o.id, o.parent_organization_id, o.owner_user_id, o.organization_type,
            o.name, o.slug, o.country_code, o.base_currency, o.status, o.card_tier,
            o.created_at, u.full_name AS owner_name
       FROM organizations o
       JOIN users u ON u.id = o.owner_user_id
      ORDER BY o.parent_organization_id NULLS FIRST, o.name ASC`
  );
  return rows;
}
