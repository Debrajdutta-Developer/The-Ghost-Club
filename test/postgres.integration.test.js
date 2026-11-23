import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL;
test("PostgreSQL schema is present and invite redemption is serialized", { skip: !databaseUrl }, async () => {
  const { Client } = pg;
  const first = new Client({ connectionString: databaseUrl });
  const second = new Client({ connectionString: databaseUrl });
  await Promise.all([first.connect(), second.connect()]);
  const codeHash = crypto.randomBytes(32).toString("hex");
  const watermark = "GHOST-WM-TEST-" + crypto.randomBytes(5).toString("hex");
  let inviteId;

  try {
    const tables = await first.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name = ANY($1::text[])",
      [["users", "invites", "audit_logs", "sessions"]],
    );
    assert.equal(tables.rowCount, 4, "expected core PostgreSQL tables from migration 001");

    const inserted = await first.query(
      "INSERT INTO invites(code_hash,full_name,designation,contact,watermark_id,expires_at) VALUES($1,$2,$3,$4,$5,NOW()+INTERVAL '1 hour') RETURNING id",
      [codeHash, "Integration Test", "Member", "integration-test", watermark],
    );
    inviteId = inserted.rows[0].id;

    await first.query("BEGIN");
    const locked = await first.query("SELECT id,redeemed_at FROM invites WHERE id=$1 FOR UPDATE", [inviteId]);
    assert.equal(locked.rowCount, 1);
    assert.equal(locked.rows[0].redeemed_at, null);

    const competingRedemption = (async () => {
      await second.query("BEGIN");
      const row = await second.query("SELECT id,redeemed_at FROM invites WHERE id=$1 FOR UPDATE", [inviteId]);
      const accepted = row.rowCount === 1 && row.rows[0].redeemed_at === null;
      if (accepted) await second.query("UPDATE invites SET redeemed_at=NOW() WHERE id=$1 AND redeemed_at IS NULL", [inviteId]);
      await second.query("COMMIT");
      return accepted;
    })();

    await new Promise(resolve => setTimeout(resolve, 100));
    await first.query("UPDATE invites SET redeemed_at=NOW() WHERE id=$1 AND redeemed_at IS NULL", [inviteId]);
    await first.query("COMMIT");

    assert.equal(await competingRedemption, false, "second concurrent redemption must observe the invite as already redeemed");
    const final = await first.query("SELECT redeemed_at FROM invites WHERE id=$1", [inviteId]);
    assert.ok(final.rows[0].redeemed_at, "invite must finish redeemed");
  } finally {
    await first.query("ROLLBACK").catch(() => {});
    await second.query("ROLLBACK").catch(() => {});
    if (inviteId !== undefined) await first.query("DELETE FROM invites WHERE id=$1", [inviteId]).catch(() => {});
    await Promise.all([first.end(), second.end()]);
  }
});
