import crypto from "node:crypto";

export class PaymentAdapterError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = "PaymentAdapterError";
    this.code = code;
    this.status = status;
  }
}

const sha256 = value => crypto.createHash("sha256").update(value).digest("hex");

function requirePositiveInteger(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new PaymentAdapterError("INVALID_AMOUNT", `${field} must be a positive integer in minor currency units.`);
  }
}

export function assertSandboxMode(env = process.env) {
  if (env.NODE_ENV === "production" || env.PAYMENT_MODE !== "sandbox") {
    throw new PaymentAdapterError(
      "SANDBOX_ONLY",
      "Mock issuer is available only when PAYMENT_MODE=sandbox outside production.",
      503
    );
  }
}

/**
 * In-memory checkout simulator. It never stores money, changes a wallet
 * balance, calls a payment network, verifies a PIN, or settles a merchant.
 */
export class MockIssuerAdapter {
  #sessions = new Map();
  #qrIndex = new Map();
  #clock;
  #ttlMs;
  #webhookSecret;

  constructor({ env = process.env, clock = () => Date.now(), ttlMs = 45_000, webhookSecret = "local-sandbox-secret" } = {}) {
    assertSandboxMode(env);
    if (!Number.isInteger(ttlMs) || ttlMs < 10_000 || ttlMs > 120_000) {
      throw new PaymentAdapterError("INVALID_TTL", "QR session lifetime must be between 10 and 120 seconds.");
    }
    if (typeof webhookSecret !== "string" || webhookSecret.length < 16) {
      throw new PaymentAdapterError("INVALID_SECRET", "Sandbox webhook secret must contain at least 16 characters.");
    }
    this.#clock = clock;
    this.#ttlMs = ttlMs;
    this.#webhookSecret = webhookSecret;
  }

  async createCheckoutSession({
    memberId,
    merchantId,
    merchantName,
    reference,
    grossAmountMinor,
    discountAmountMinor = 0,
    currency = "INR"
  }) {
    if (!memberId || !merchantId || !merchantName || !reference) {
      throw new PaymentAdapterError("MISSING_FIELDS", "Member, merchant, merchant name and reference are required.");
    }
    requirePositiveInteger(grossAmountMinor, "grossAmountMinor");
    if (!Number.isSafeInteger(discountAmountMinor) || discountAmountMinor < 0 || discountAmountMinor >= grossAmountMinor) {
      throw new PaymentAdapterError("INVALID_DISCOUNT", "Discount must be a non-negative integer smaller than the gross amount.");
    }
    if (currency !== "INR") {
      throw new PaymentAdapterError("UNSUPPORTED_CURRENCY", "Sandbox checkout currently supports INR only.");
    }
    if ([...this.#sessions.values()].some(item => item.reference === reference)) {
      throw new PaymentAdapterError("DUPLICATE_REFERENCE", "Checkout reference already exists.", 409);
    }

    const id = `gcs_${crypto.randomBytes(12).toString("hex")}`;
    const qrToken = crypto.randomBytes(32).toString("base64url");
    const now = this.#clock();
    const session = {
      id, reference, memberId: String(memberId), merchantId: String(merchantId),
      merchantName: String(merchantName), currency,
      grossAmountMinor, discountAmountMinor,
      payableAmountMinor: grossAmountMinor - discountAmountMinor,
      qrTokenHash: sha256(qrToken), status: "PENDING",
      createdAt: now, expiresAt: now + this.#ttlMs
    };
    this.#sessions.set(id, session);
    this.#qrIndex.set(session.qrTokenHash, id);

    return {
      id, reference, qrPayload: qrToken,
      currency, grossAmountMinor, discountAmountMinor,
      payableAmountMinor: session.payableAmountMinor,
      expiresAt: new Date(session.expiresAt).toISOString(),
      status: session.status,
      mode: "SIMULATION_ONLY"
    };
  }

  async inspectQr(qrPayload) {
    if (typeof qrPayload !== "string" || qrPayload.length < 20) {
      throw new PaymentAdapterError("INVALID_QR", "QR token is invalid.");
    }
    const id = this.#qrIndex.get(sha256(qrPayload));
    const session = id && this.#sessions.get(id);
    if (!session) throw new PaymentAdapterError("QR_NOT_FOUND", "QR session was not found.", 404);
    if (session.expiresAt <= this.#clock()) {
      session.status = "EXPIRED";
      throw new PaymentAdapterError("QR_EXPIRED", "QR session has expired.", 410);
    }
    if (session.status !== "PENDING") {
      throw new PaymentAdapterError("SESSION_NOT_PENDING", "Checkout session is no longer pending.", 409);
    }
    return {
      sessionId: session.id,
      merchantName: session.merchantName,
      currency: session.currency,
      grossAmountMinor: session.grossAmountMinor,
      discountAmountMinor: session.discountAmountMinor,
      payableAmountMinor: session.payableAmountMinor,
      expiresAt: new Date(session.expiresAt).toISOString(),
      status: session.status,
      mode: "SIMULATION_ONLY"
    };
  }

  async simulateIssuerApproval({ sessionId, memberId, approved = true }) {
    const session = this.#sessions.get(sessionId);
    if (!session) throw new PaymentAdapterError("SESSION_NOT_FOUND", "Checkout session was not found.", 404);
    if (session.memberId !== String(memberId)) {
      throw new PaymentAdapterError("MEMBER_MISMATCH", "This checkout belongs to a different member.", 403);
    }
    if (session.expiresAt <= this.#clock()) {
      session.status = "EXPIRED";
      throw new PaymentAdapterError("QR_EXPIRED", "Checkout session has expired.", 410);
    }
    if (session.status !== "PENDING") {
      throw new PaymentAdapterError("SESSION_NOT_PENDING", "Checkout session is no longer pending.", 409);
    }
    session.status = approved ? "SIMULATED_APPROVED" : "SIMULATED_DECLINED";
    session.completedAt = this.#clock();
    return {
      sessionId: session.id,
      reference: session.reference,
      status: session.status,
      currency: session.currency,
      payableAmountMinor: session.payableAmountMinor,
      mode: "SIMULATION_ONLY",
      notice: "No funds moved. No wallet balance or merchant settlement was changed."
    };
  }

  signSandboxWebhook(rawBody) {
    return crypto.createHmac("sha256", this.#webhookSecret).update(rawBody).digest("hex");
  }

  verifySandboxWebhook(rawBody, signature) {
    if (typeof rawBody !== "string" || typeof signature !== "string") return false;
    const expected = Buffer.from(this.signSandboxWebhook(rawBody), "hex");
    let supplied;
    try { supplied = Buffer.from(signature, "hex"); } catch { return false; }
    return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
  }

  async transfer() {
    throw new PaymentAdapterError("ISSUER_REQUIRED", "Member transfers are disabled until an authorised issuer integration is approved.", 503);
  }

  async cashOut() {
    throw new PaymentAdapterError("ISSUER_REQUIRED", "Cash-out is disabled until an authorised issuer integration is approved.", 503);
  }

  async getWalletBalance() {
    throw new PaymentAdapterError("ISSUER_REQUIRED", "The mock adapter does not maintain or represent a real-money wallet balance.", 503);
  }
}
