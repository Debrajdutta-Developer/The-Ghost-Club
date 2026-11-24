import crypto from "node:crypto";
import { db, transaction } from "./db.js";
import { hashValue } from "./utils.js";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";

function oauthConfig() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_DRIVE_REDIRECT_URI) {
    throw new Error("Google Drive OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_DRIVE_REDIRECT_URI.");
  }
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: GOOGLE_DRIVE_REDIRECT_URI };
}

function encryptionKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be configured before Google Drive can be connected.");
  return crypto.createHash("sha256").update(secret + ":the-ghost-club-google-drive").digest();
}

function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64")
  };
}

function decrypt(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.auth_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

async function responseJson(response, label) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error_description || data.error?.message || label + " failed");
  return data;
}

export async function createGoogleDriveAuthorizationUrl(adminId) {
  const cfg = oauthConfig();
  const state = crypto.randomBytes(32).toString("base64url");
  await db.prepare(
    "INSERT INTO integration_states(state_hash,admin_user_id,expires_at) VALUES(?,?,NOW()+INTERVAL '10 minutes') RETURNING state_hash"
  ).run(hashValue(state), adminId);

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: DRIVE_SCOPE + " https://www.googleapis.com/auth/userinfo.email",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state
  }).toString();
  return url.toString();
}

export async function completeGoogleDriveAuthorization(code, state) {
  const cfg = oauthConfig();
  const stateRow = await transaction(async () => {
    const row = await db.prepare(
      "SELECT state_hash,admin_user_id FROM integration_states WHERE state_hash=? AND expires_at>NOW() FOR UPDATE"
    ).get(hashValue(state));
    if (!row) throw new Error("Google Drive authorization state is invalid or expired.");
    await db.prepare("DELETE FROM integration_states WHERE state_hash=?").run(row.state_hash);
    return row;
  });

  const tokenData = await responseJson(await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: "authorization_code"
    })
  }), "Google token exchange");

  if (!tokenData.refresh_token) {
    throw new Error("Google did not return a refresh token. Disconnect the app in Google Account permissions and connect again.");
  }

  const profile = await responseJson(await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: "Bearer " + tokenData.access_token }
  }), "Google account verification");

  const email = String(profile.email || "").toLowerCase();
  if (profile.verified_email !== true || !email) {
    throw new Error("Google account verification failed.");
  }

  const encrypted = encrypt(tokenData.refresh_token);
  await db.prepare(`INSERT INTO integration_secrets(provider,email,ciphertext,iv,auth_tag,updated_at)
    VALUES('google-drive',?,?,?,?,NOW())
    ON CONFLICT(provider) DO UPDATE SET email=EXCLUDED.email,ciphertext=EXCLUDED.ciphertext,iv=EXCLUDED.iv,auth_tag=EXCLUDED.auth_tag,updated_at=NOW() RETURNING provider`)
    .run(email, encrypted.ciphertext, encrypted.iv, encrypted.tag);

  return { email, adminId: stateRow.admin_user_id };
}

export async function getGoogleDriveStatus() {
  const row = await db.prepare("SELECT email,updated_at FROM integration_secrets WHERE provider='google-drive'").get();
  return { connected: Boolean(row), email: row?.email || null, updatedAt: row?.updated_at || null };
}

export async function disconnectGoogleDrive() {
  const row = await db.prepare("SELECT ciphertext,iv,auth_tag FROM integration_secrets WHERE provider='google-drive'").get();
  if (row) {
    try {
      const refreshToken = decrypt(row);
      await fetch("https://oauth2.googleapis.com/revoke?token=" + encodeURIComponent(refreshToken), { method: "POST" });
    } catch {}
  }
  await db.prepare("DELETE FROM integration_secrets WHERE provider='google-drive'").run();
}

async function getAccessToken() {
  const row = await db.prepare("SELECT ciphertext,iv,auth_tag,email FROM integration_secrets WHERE provider='google-drive'").get();
  if (!row) throw new Error("Google Drive is not connected.");
  const cfg = oauthConfig();
  const data = await responseJson(await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: decrypt(row),
      grant_type: "refresh_token"
    })
  }), "Google Drive access token refresh");
  return { accessToken: data.access_token, email: row.email };
}

export async function createDriveFolder(name, parentId=null) {
  const { accessToken } = await getAccessToken();
  const body = { name, mimeType: "application/vnd.google-apps.folder" };
  if (parentId) body.parents = [parentId];
  const response = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,parents", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  return responseJson(response, "Google Drive folder creation");
}

export async function uploadDriveFile({ name, contentType, body, parentId }) {
  const { accessToken } = await getAccessToken();
  const metadata = { name };
  if (parentId) metadata.parents = [parentId];

  const boundary = "ghostclub-" + crypto.randomBytes(12).toString("hex");
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`
  );
  const ending = Buffer.from(`\r\n--${boundary}--`);
  const payload = Buffer.concat([preamble, Buffer.isBuffer(body) ? body : Buffer.from(body), ending]);

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "multipart/related; boundary=" + boundary,
        "Content-Length": String(payload.length)
      },
      body: payload
    }
  );
  return responseJson(response, "Google Drive file upload");
}
