import crypto from "node:crypto";
import { db, transaction } from "./db.js";
import { hashValue } from "./utils.js";

const SENDER = (process.env.GMAIL_SENDER_EMAIL || "theghostcompany.pvt.ltd@gmail.com").toLowerCase();
function oauthConfig() {
  // Reuse the existing Google OAuth web client when Gmail-specific aliases are not set.
  const clientId = process.env.GMAIL_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GMAIL_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Gmail OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GMAIL_REDIRECT_URI, or provide the GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET aliases.");
  }
  return { clientId, clientSecret, redirectUri };
}
function encryptionKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be configured before Gmail can be connected.");
  return crypto.createHash("sha256").update(secret + ":the-ghost-club-gmail").digest();
}
function encrypt(value) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return { ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}
function decrypt(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.auth_tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext, "base64")), decipher.final()]).toString("utf8");
}
async function responseJson(response, label) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error_description || data.error?.message || label + " failed");
  return data;
}
export async function createGmailAuthorizationUrl(adminId) {
  const cfg = oauthConfig();
  const state = crypto.randomBytes(32).toString("base64url");
  await db.prepare("INSERT INTO integration_states(state_hash,admin_user_id,expires_at) VALUES(?,?,NOW()+INTERVAL '10 minutes') RETURNING state_hash").run(hashValue(state), adminId);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email",
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state
  }).toString();
  return url.toString();
}
export async function completeGmailAuthorization(code, state) {
  const cfg = oauthConfig();
  const stateRow = await transaction(async () => {
    const row = await db.prepare("SELECT state_hash,admin_user_id FROM integration_states WHERE state_hash=? AND expires_at>NOW() FOR UPDATE").get(hashValue(state));
    if (!row) throw new Error("Gmail authorization state is invalid or expired.");
    await db.prepare("DELETE FROM integration_states WHERE state_hash=?").run(row.state_hash);
    return row;
  });
  const tokenData = await responseJson(await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code" })
  }), "Google token exchange");
  if (!tokenData.refresh_token) throw new Error("Google did not return a refresh token. Disconnect the app in Google Account permissions and connect again.");
  const profile = await responseJson(await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + tokenData.access_token }
  }), "Google account verification");
  const connectedEmail = String(profile.email || "").toLowerCase();
  if (profile.verified_email !== true || connectedEmail !== SENDER) {
    throw new Error("Connected Google account does not match the configured company sender address.");
  }
  const encrypted = encrypt(tokenData.refresh_token);
  await db.prepare(`INSERT INTO integration_secrets(provider,email,ciphertext,iv,auth_tag,updated_at)
    VALUES('gmail',?,?,?,?,NOW())
    ON CONFLICT(provider) DO UPDATE SET email=EXCLUDED.email,ciphertext=EXCLUDED.ciphertext,iv=EXCLUDED.iv,auth_tag=EXCLUDED.auth_tag,updated_at=NOW() RETURNING provider`)
    .run(connectedEmail, encrypted.ciphertext, encrypted.iv, encrypted.tag);
  return { email: connectedEmail, adminId: stateRow.admin_user_id };
}
export async function getGmailStatus() {
  const row = await db.prepare("SELECT email,updated_at FROM integration_secrets WHERE provider='gmail'").get();
  return { connected: Boolean(row), email: row?.email || null, sender: SENDER, updatedAt: row?.updated_at || null };
}
async function gmailAccessToken() {
  const row = await db.prepare("SELECT ciphertext,iv,auth_tag,email FROM integration_secrets WHERE provider='gmail'").get();
  if (!row || row.email !== SENDER) throw new Error("Company Gmail sender is not connected.");
  const cfg = oauthConfig();
  const data = await responseJson(await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: decrypt(row), grant_type: "refresh_token" })
  }), "Gmail access token refresh");
  return data.access_token;
}
export async function sendInvitationEmail({ to, fullName, redeemUrl, expiresAt }) {
  const accessToken = await gmailAccessToken();
  const subject = "Your official invitation to The Ghost Club";
  const body = [
    "Hello " + fullName + ",",
    "",
    "You have been invited to register for The Ghost Club.",
    "Use the secure, single-use invitation link below to review the invitation and complete your registration:",
    redeemUrl,
    "",
    "This invitation expires at " + new Date(expiresAt).toUTCString() + ".",
    "Do not forward this link. If you did not expect this invitation, you can ignore this email.",
    "",
    "The Ghost Club",
    SENDER
  ].join("\r\n");
  const mime = [
    "To: " + to, "From: The Ghost Club <" + SENDER + ">", "Subject: " + subject,
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: 7bit", "", body
  ].join("\r\n");
  const raw = Buffer.from(mime, "utf8").toString("base64url");
  await responseJson(await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ raw })
  }), "Gmail send");
  return { sent: true, sender: SENDER };
}
