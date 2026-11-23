import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import dotenv from "dotenv";
import { db } from "./db.js";
dotenv.config();

const isProduction = process.env.NODE_ENV === "production";
const configuredSecret = process.env.JWT_SECRET;
if (isProduction && (!configuredSecret || configuredSecret.length < 32)) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters in production.");
}
const secret = configuredSecret || "development-secret-change-me";
const issuer = "the-ghost-club";
const parsedSessionHours = Number(process.env.SESSION_HOURS || 8);
if (!Number.isInteger(parsedSessionHours) || parsedSessionHours < 1 || parsedSessionHours > 168) {
  throw new Error("SESSION_HOURS must be an integer between 1 and 168.");
}
const sessionHours = parsedSessionHours;
const jwtOptions = { issuer, algorithm: "HS256" };

async function createSession(userId) {
  const sessionId = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + sessionHours * 60 * 60 * 1000).toISOString();
  await db.prepare("INSERT INTO sessions(session_id,user_id,expires_at) VALUES(?,?,?)").run(sessionId, userId, expiresAt);
  return { sessionId, expiresAt };
}

export async function signToken(user) {
  const s = await createSession(user.id);
  return jwt.sign(
    { sub: String(user.id), role: user.role, branchId: user.branch_id ?? null, sid: s.sessionId },
    secret,
    { ...jwtOptions, expiresIn: sessionHours + "h" },
  );
}

export async function revokeSession(sessionId) {
  if (!sessionId) return;
  await db.prepare("UPDATE sessions SET revoked_at=NOW() WHERE session_id=? AND revoked_at IS NULL").run(sessionId);
}

export async function revokeAllUserSessions(userId) {
  await db.prepare("UPDATE sessions SET revoked_at=NOW() WHERE user_id=? AND revoked_at IS NULL").run(userId);
}

export function hashPassword(password) {
  return bcrypt.hashSync(password, 12);
}

export function verifyPassword(password, hash) {
  if (typeof password !== "string" || typeof hash !== "string" || !hash) return false;
  return bcrypt.compareSync(password, hash);
}

export function auth(roles = []) {
  return async (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Authentication required" });

    try {
      const payload = jwt.verify(token, secret, { issuer, algorithms: ["HS256"] });
      if (
        typeof payload.sub !== "string" ||
        typeof payload.sid !== "string" ||
        !["ADMIN", "BRANCH_MANAGER", "MEMBER"].includes(payload.role)
      ) {
        return res.status(401).json({ error: "Invalid or expired session" });
      }

      const session = await db.prepare(
        "SELECT session_id FROM sessions WHERE session_id=? AND user_id=? AND revoked_at IS NULL AND expires_at>NOW()",
      ).get(payload.sid, payload.sub);
      if (!session) return res.status(401).json({ error: "Session expired or revoked" });

      const user = await db.prepare(
        "SELECT id,role,status,branch_id FROM users WHERE id=?",
      ).get(payload.sub);
      if (!user || user.status !== "ACTIVE" || user.role !== payload.role) {
        return res.status(401).json({ error: "Account session is no longer active" });
      }

      if (user.role === "BRANCH_MANAGER") {
        if (!user.branch_id) return res.status(401).json({ error: "Branch manager account is not assigned to a branch" });
        const branch = await db.prepare("SELECT id FROM branches WHERE id=? AND active=TRUE").get(user.branch_id);
        if (!branch) return res.status(401).json({ error: "Branch is inactive" });
      }

      if (roles.length && !roles.includes(user.role)) {
        return res.status(403).json({ error: "Insufficient permissions" });
      }

      await db.prepare("UPDATE sessions SET last_seen_at=NOW() WHERE session_id=?").run(payload.sid);
      req.user = { ...payload, role: user.role, branchId: user.branch_id ?? null };
      return next();
    } catch {
      return res.status(401).json({ error: "Invalid or expired session" });
    }
  };
}
