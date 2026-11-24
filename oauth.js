import crypto from "node:crypto";
import { db, transaction, audit } from "./db.js";
import { hashValue, safeUser } from "./utils.js";
import { hashPassword, signToken } from "./auth.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
let jwksCache = { expiresAt: 0, keys: [] };

function b64url(value) {
  return Buffer.from(value).toString("base64url");
}

function signState(payload) {
  const body = b64url(JSON.stringify(payload));
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("OAuth signing secret is not configured");
  const mac = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return body + "." + mac;
}

function verifyState(state) {
  const [body, mac] = String(state || "").split(".");
  if (!body || !mac) throw new Error("Invalid OAuth state");
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) throw new Error("OAuth signing secret is not configured");
  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error("Invalid OAuth state");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new Error("OAuth state expired");
  return payload;
}

function parseCookies(req) {
  const cookies = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { cookies[key] = decodeURIComponent(value); } catch { cookies[key] = value; }
  }
  return cookies;
}

function frontendUrl(req) {
  const configured = process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL;
  return (configured || (req.protocol + "://" + req.get("host"))).replace(/\/$/, "");
}

function clearStateCookie(res) {
  res.setHeader("Set-Cookie", "ghost_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
  res.setHeader("Cache-Control", "no-store");
}

async function googleKeys() {
  if (Date.now() < jwksCache.expiresAt && jwksCache.keys.length) return jwksCache.keys;
  const response = await fetch(GOOGLE_JWKS_URL, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Unable to load Google signing keys");
  const data = await response.json();
  jwksCache = { keys: data.keys || [], expiresAt: Date.now() + 60 * 60 * 1000 };
  return jwksCache.keys;
}

async function verifyGoogleIdToken(idToken, expectedNonce) {
  const [encodedHeader, encodedPayload, encodedSignature] = String(idToken || "").split(".");
  if (!encodedHeader || !encodedPayload || !encodedSignature) throw new Error("Malformed Google ID token");
  const header = JSON.parse(Buffer.from(encodedHeader, "base64url").toString("utf8"));
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  if (header.alg !== "RS256") throw new Error("Unsupported Google token algorithm");
  const key = (await googleKeys()).find((item) => item.kid === header.kid);
  if (!key) throw new Error("Google signing key not found");
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(encodedHeader + "." + encodedPayload);
  verifier.end();
  if (!verifier.verify(crypto.createPublicKey({ key, format: "jwk" }), Buffer.from(encodedSignature, "base64url"))) {
    throw new Error("Invalid Google ID token signature");
  }
  const issuerValid = payload.iss === "https://accounts.google.com" || payload.iss === "accounts.google.com";
  if (!issuerValid || payload.aud !== process.env.GOOGLE_CLIENT_ID) throw new Error("Invalid Google token issuer or audience");
  if (!payload.email || payload.email_verified !== true) throw new Error("Google email is not verified");
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) throw new Error("Google ID token expired");
  if (!payload.nonce || payload.nonce !== expectedNonce) throw new Error("Google nonce validation failed");
  return payload;
}

export function googleStart(req, res) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    return res.status(503).json({ error: "Google sign-in is not configured on the production server." });
  }
  try {
    const inviteCode = String(req.query.inviteCode || "").trim().toUpperCase();
    const nonce = crypto.randomBytes(24).toString("base64url");
    const state = signState({
      inviteCode: inviteCode || null,
      nonce,
      exp: Math.floor(Date.now() / 1000) + 600
    });
    res.setHeader("Set-Cookie", "ghost_oauth_state=" + encodeURIComponent(state) + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600");
    res.setHeader("Cache-Control", "no-store");
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      prompt: "select_account"
    });
    return res.redirect(GOOGLE_AUTH_URL + "?" + params.toString());
  } catch (error) {
    console.error("[google-signin] start failed:", String(error.message || error).slice(0, 160));
    return res.status(503).json({ error: "Google sign-in could not be started. Check the server OAuth configuration." });
  }
}

export async function googleCallback(req, res) {
  let stage = "callback_received";
  const base = frontendUrl(req);
  try {
    if (req.query.error) throw new Error("Google authorization was cancelled");
    const state = String(req.query.state || "");
    const cookieState = parseCookies(req).ghost_oauth_state;
    stage = "state_validation";
    if (!cookieState || cookieState !== state) throw new Error("OAuth state mismatch");
    const stateData = verifyState(state);
    const code = String(req.query.code || "");
    if (!code) throw new Error("Google authorization code missing");

    stage = "token_exchange";
    const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID || "",
        client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
        redirect_uri: process.env.GOOGLE_REDIRECT_URI || "",
        grant_type: "authorization_code"
      }),
      signal: AbortSignal.timeout(15000)
    });
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.id_token) {
      const error = new Error("Google token exchange failed");
      error.code = String(tokenData.error || "token_response_invalid").slice(0, 80);
      error.status = tokenResponse.status;
      throw error;
    }

    stage = "id_token_verification";
    const googleUser = await verifyGoogleIdToken(tokenData.id_token, stateData.nonce);
    const email = String(googleUser.email).trim().toLowerCase();

    stage = "account_lookup";
    let user = await db.prepare("SELECT * FROM users WHERE LOWER(email)=?").get(email);
    if (!user) {
      if (!stateData.inviteCode) {
        clearStateCookie(res);
        return res.redirect(base + "/?oauth_error=invitation_required");
      }
      stage = "invite_validation";
      const invite = await db.prepare(
        "SELECT * FROM invites WHERE code_hash=? AND redeemed_at IS NULL AND expires_at>NOW()"
      ).get(hashValue(stateData.inviteCode));
      if (!invite) {
        clearStateCookie(res);
        return res.redirect(base + "/?oauth_error=invalid_invitation");
      }

      stage = "member_creation";
      user = await transaction(async () => {
        const serialId = "GHOST-" + crypto.randomBytes(4).toString("hex").toUpperCase();
        const passwordHash = hashPassword(crypto.randomBytes(32).toString("base64url"));
        const created = await db.prepare(
          "INSERT INTO users(role,email,phone,password_hash,full_name,designation,serial_id,watermark_id,watermark_hash) VALUES('MEMBER',?,?,?,?,?,?,?,?)"
        ).run(email, invite.contact, passwordHash, invite.full_name, invite.designation, serialId, invite.watermark_id, hashValue(invite.watermark_id));
        await db.prepare("UPDATE invites SET redeemed_at=NOW(),delivery_status='REDEEMED' WHERE id=? AND redeemed_at IS NULL AND revoked_at IS NULL").run(invite.id);
        await audit(null, "INVITE_REDEEMED", "INVITE", invite.id, { memberId: created.lastInsertRowid, provider: "google" });
        return await db.prepare("SELECT * FROM users WHERE id=?").get(created.lastInsertRowid);
      });
    }

    stage = "account_authorization";
    if (user.status !== "ACTIVE") {
      clearStateCookie(res);
      return res.redirect(base + "/?oauth_error=account_inactive");
    }
    if (user.role === "ADMIN") {
      const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
      if (!adminEmail || email !== adminEmail) {
        clearStateCookie(res);
        return res.redirect(base + "/?oauth_error=admin_not_authorized");
      }
    } else if (user.role !== "MEMBER") {
      clearStateCookie(res);
      return res.redirect(base + "/?oauth_error=account_not_authorized");
    }

    // Record Google sign-ins in the same audit trail as password sign-ins.
    await audit(user.id, "LOGIN", "USER", user.id, { provider: "google" });
    stage = "session_creation";
    const token = await signToken(user);
    clearStateCookie(res);
    return res.redirect(base + "/?oauth_token=" + encodeURIComponent(token));
  } catch (error) {
    console.error("[google-signin] callback failed", {
      stage,
      message: String(error?.message || "Unknown error").slice(0, 160),
      code: error?.code ? String(error.code).slice(0, 80) : null,
      status: Number.isInteger(error?.status) ? error.status : null
    });
    clearStateCookie(res);
    return res.redirect(base + "/?oauth_error=signin_failed");
  }
}
