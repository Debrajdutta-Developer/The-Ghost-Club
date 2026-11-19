import Database from "better-sqlite3";
import dotenv from "dotenv";
import { pool, transaction } from "../db-pg.js";
import crypto from "node:crypto";

dotenv.config();

const sqliteFile = process.env.LEGACY_DB_FILE || process.env.DB_FILE || "./data/ghost-club.db";
const sqlite = new Database(sqliteFile, { readonly: true });

function rows(table) {
  try { return sqlite.prepare(`SELECT * FROM ${table}`).all(); }
  catch (error) {
    if (String(error.message).includes("no such table")) return [];
    throw error;
  }
}

async function migrate() {
  const users = rows("users");
  const branches = rows("branches");
  const wallet = rows("wallet_transactions");
  const access = rows("access_logs");

  await transaction(async (client) => {
    for (const u of users) {
      await client.query(
        `INSERT INTO users
          (id,role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash,coin_balance,welcome_credited,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET
           role=EXCLUDED.role,email=EXCLUDED.email,phone=EXCLUDED.phone,password_hash=EXCLUDED.password_hash,
           full_name=EXCLUDED.full_name,designation=EXCLUDED.designation,serial_id=EXCLUDED.serial_id,
           watermark_id=EXCLUDED.watermark_id,watermark_hash=EXCLUDED.watermark_hash,
           coin_balance=EXCLUDED.coin_balance,welcome_credited=EXCLUDED.welcome_credited`,
        [u.id,u.role,u.email,u.phone,u.password_hash,u.full_name,u.designation,u.serial_id,
         u.watermark_id,u.watermark_hash,u.coin_balance,u.welcome_credited,u.created_at]
      );

      if (u.branch_id) {
        const org = await client.query(
          "SELECT id FROM organizations WHERE slug = $1 LIMIT 1",
          ["legacy-branch-" + u.branch_id]
        );
        if (org.rowCount) {
          const role = u.role === "BRANCH_MANAGER" ? "OWNER" : "MEMBER";
          await client.query(
            `INSERT INTO organization_memberships
              (organization_id,user_id,membership_role,status)
             VALUES($1,$2,$3,'ACTIVE')
             ON CONFLICT (organization_id,user_id) DO NOTHING`,
            [org.rows[0].id,u.id,role]
          );
        }
      }

      await client.query(
        `INSERT INTO wallet_accounts(owner_user_id,currency,coin_balance)
         VALUES($1,'INR',$2)
         ON CONFLICT (owner_user_id) DO UPDATE SET coin_balance=EXCLUDED.coin_balance`,
        [u.id, u.coin_balance || 0]
      );
    }

    for (const b of branches) {
      const existing = await client.query(
        "SELECT id FROM organizations WHERE slug = $1 LIMIT 1",
        ["legacy-branch-" + b.id]
      );
      if (existing.rowCount) continue;

      const manager = await client.query(
        "SELECT id FROM users WHERE email = $1 LIMIT 1",
        ["branch-" + b.id + "@ghostclub.local"]
      );
      if (!manager.rowCount) continue;

      const org = await client.query(
        `INSERT INTO organizations
          (owner_user_id,organization_type,name,slug,country_code,base_currency,status,card_tier)
         VALUES($1,'MAIN_CLUB',$2,$3,'IN','INR',$4,'BLACK')
         RETURNING id`,
        [manager.rows[0].id, b.club_name, "legacy-branch-" + b.id, b.active ? "ACTIVE" : "SUSPENDED"]
      );

      await client.query(
        `INSERT INTO organization_closure(ancestor_id,descendant_id,depth)
         VALUES($1,$1,0)
         ON CONFLICT DO NOTHING`,
        [org.rows[0].id]
      );

      await client.query(
        `INSERT INTO organization_memberships
          (organization_id,user_id,membership_role,status)
         VALUES($1,$2,'OWNER','ACTIVE')
         ON CONFLICT (organization_id,user_id) DO NOTHING`,
        [org.rows[0].id, manager.rows[0].id]
      );
    }

    for (const u of users) {
      if (!u.branch_id) continue;
      const org = await client.query("SELECT id FROM organizations WHERE slug = $1 LIMIT 1", ["legacy-branch-" + u.branch_id]);
      if (!org.rowCount) continue;
      const role = u.role === "BRANCH_MANAGER" ? "OWNER" : "MEMBER";
      await client.query(
        `INSERT INTO organization_memberships (organization_id,user_id,membership_role,status)
         VALUES($1,$2,$3,'ACTIVE')
         ON CONFLICT (organization_id,user_id) DO NOTHING`,
        [org.rows[0].id,u.id,role]
      );
    }

    for (const tx of wallet) {
      const walletRow = await client.query(
        "SELECT id FROM wallet_accounts WHERE owner_user_id = $1 LIMIT 1",
        [tx.member_id]
      );
      if (!walletRow.rowCount) continue;

      const exists = await client.query(
        "SELECT id FROM wallet_ledger WHERE reference = $1 LIMIT 1",
        [tx.reference]
      );
      if (exists.rowCount) continue;

      const typeMap = {
        WELCOME: ["CREDIT", 1],
        CASH_TOPUP: ["CREDIT", 1],
        PAYMENT_TOPUP: ["CREDIT", 1],
        ENTRY: ["DEBIT", -1],
        POS_DEBIT: ["SERVICE_REDEMPTION", -1],
        REVERSAL: ["REVERSAL", 1]
      };
      const [entryType, direction] = typeMap[tx.type] || ["ADJUSTMENT", tx.amount >= 0 ? 1 : -1];
      const amount = Math.abs(Number(tx.amount));
      await client.query(
        `INSERT INTO wallet_ledger
          (wallet_account_id,transaction_group_id,entry_type,amount_coins,direction,balance_after,reference,metadata,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)
         ON CONFLICT (reference) DO NOTHING`,
        [walletRow.rows[0].id, crypto.randomUUID(), entryType, amount, direction,
         Math.max(0, Number(tx.balance_after)), tx.reference,
         JSON.stringify({ legacyType: tx.type, legacyBranchId: tx.branch_id, legacyNote: tx.note || null }),
         tx.created_at]
      );
    }

    await client.query(
      "SELECT setval(pg_get_serial_sequence('users','id'), COALESCE((SELECT MAX(id) FROM users),1), true)"
    );
  });

  console.log(`Legacy migration complete: users=${users.length}, branches=${branches.length}, walletTransactions=${wallet.length}, accessLogs=${access.length}`);
}

try {
  await migrate();
} finally {
  sqlite.close();
  await pool.end();
}
