import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
dotenv.config();
const dbFile=process.env.DB_FILE||"./data/ghost-club.db";
fs.mkdirSync(path.dirname(path.resolve(dbFile)),{recursive:true});
export const db=new Database(dbFile);
db.pragma("journal_mode=WAL");db.pragma("foreign_keys=ON");db.pragma("busy_timeout=5000");
db.exec(`
CREATE TABLE IF NOT EXISTS branches(
 id INTEGER PRIMARY KEY AUTOINCREMENT, club_name TEXT NOT NULL UNIQUE, secret_location TEXT NOT NULL,
 manager_name TEXT NOT NULL, manager_contact TEXT NOT NULL UNIQUE, credential_hash TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS users(
 id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL CHECK(role IN('ADMIN','BRANCH_MANAGER','MEMBER')),
 email TEXT UNIQUE, phone TEXT, password_hash TEXT, full_name TEXT NOT NULL, designation TEXT,
 serial_id TEXT UNIQUE, watermark_id TEXT UNIQUE, watermark_hash TEXT, coin_balance INTEGER NOT NULL DEFAULT 0 CHECK(coin_balance>=0),
 welcome_credited INTEGER NOT NULL DEFAULT 0, branch_id INTEGER, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(branch_id) REFERENCES branches(id)
);
CREATE TABLE IF NOT EXISTS invites(
 id INTEGER PRIMARY KEY AUTOINCREMENT, code_hash TEXT NOT NULL UNIQUE, full_name TEXT NOT NULL,
 designation TEXT NOT NULL, contact TEXT NOT NULL, watermark_id TEXT NOT NULL UNIQUE,
 expires_at TEXT NOT NULL, redeemed_at TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS wallet_transactions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL, branch_id INTEGER,
 type TEXT NOT NULL CHECK(type IN('WELCOME','CASH_TOPUP','PAYMENT_TOPUP','ENTRY','POS_DEBIT','REVERSAL')),
 amount INTEGER NOT NULL CHECK(amount<>0), balance_after INTEGER NOT NULL CHECK(balance_after>=0),
 reference TEXT NOT NULL UNIQUE, note TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(member_id) REFERENCES users(id), FOREIGN KEY(branch_id) REFERENCES branches(id)
);
CREATE TABLE IF NOT EXISTS access_logs(
 id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL, branch_id INTEGER NOT NULL,
 entry_at TEXT NOT NULL DEFAULT(datetime('now')), exit_at TEXT, entry_reference TEXT NOT NULL UNIQUE,
 FOREIGN KEY(member_id) REFERENCES users(id), FOREIGN KEY(branch_id) REFERENCES branches(id)
);
CREATE TABLE IF NOT EXISTS payment_intents(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 reference TEXT NOT NULL UNIQUE,
 member_id INTEGER NOT NULL,
 method TEXT NOT NULL CHECK(method IN('UPI','CARD','NETBANKING','USDT')),
 amount INTEGER NOT NULL CHECK(amount>0),
 status TEXT NOT NULL CHECK(status IN('PENDING','CONFIRMED','FAILED','EXPIRED')),
 idempotency_key TEXT NOT NULL UNIQUE,
 provider TEXT NOT NULL DEFAULT 'ghost-sandbox',
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 confirmed_at TEXT,
 FOREIGN KEY(member_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS payment_events(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 intent_id INTEGER NOT NULL,
 event_id TEXT NOT NULL UNIQUE,
 event_type TEXT NOT NULL,
 payload_hash TEXT NOT NULL,
 signature_valid INTEGER NOT NULL CHECK(signature_valid IN(0,1)),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(intent_id) REFERENCES payment_intents(id)
);
CREATE TABLE IF NOT EXISTS sessions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL,
 expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 last_seen_at TEXT NOT NULL DEFAULT(datetime('now')),
 FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON sessions(user_id,revoked_at,expires_at);

CREATE TABLE IF NOT EXISTS audit_logs(
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor_user_id INTEGER, action TEXT NOT NULL,
 entity_type TEXT NOT NULL, entity_id INTEGER, metadata_json TEXT,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), FOREIGN KEY(actor_user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_wallet_member_created ON wallet_transactions(member_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_access_branch_entry ON access_logs(branch_id,entry_at DESC);\nCREATE TABLE IF NOT EXISTS asset_preferences(\n id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL UNIQUE, card_template_url TEXT, club_logo_url TEXT, official_stamp_url TEXT,\n FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE\n);
`);
function addColumnIfMissing(table, column, sql) {
  try {
    db.exec(sql);
  } catch (error) {
    if (/duplicate column name/i.test(String(error?.message || error))) return;
    console.error(`[db:migration] Failed adding ${table}.${column}:`, error);
    throw error;
  }
}

addColumnIfMissing("users", "status", "ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','SUSPENDED'))");
addColumnIfMissing("users", "card_level", "ALTER TABLE users ADD COLUMN card_level INTEGER NOT NULL DEFAULT 1 CHECK(card_level BETWEEN 1 AND 10)");
addColumnIfMissing("users", "referred_by_user_id", "ALTER TABLE users ADD COLUMN referred_by_user_id INTEGER REFERENCES users(id)");
addColumnIfMissing("branches", "parent_branch_id", "ALTER TABLE branches ADD COLUMN parent_branch_id INTEGER REFERENCES branches(id)");
addColumnIfMissing("branches", "hierarchy_level", "ALTER TABLE branches ADD COLUMN hierarchy_level INTEGER NOT NULL DEFAULT 9 CHECK(hierarchy_level BETWEEN 1 AND 9)");
addColumnIfMissing("invites", "referrer_user_id", "ALTER TABLE invites ADD COLUMN referrer_user_id INTEGER REFERENCES users(id)");
addColumnIfMissing("invites", "card_level", "ALTER TABLE invites ADD COLUMN card_level INTEGER NOT NULL DEFAULT 1 CHECK(card_level BETWEEN 1 AND 10)");

export function transaction(fn){return db.transaction(fn)();}
export function audit(actor,action,type,id,meta={}){db.prepare("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata_json) VALUES(?,?,?,?,?)").run(actor??null,action,type,id??null,JSON.stringify(meta));}
