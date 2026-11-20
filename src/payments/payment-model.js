const PAYMENT_MODELS = new Set(["SANDBOX", "SINGLE_ENTITY_CLOSED_LOOP", "TSP_MARKETPLACE"]);

export class PaymentModelError extends Error {
  constructor(message, code = "PAYMENT_MODEL_BLOCKED") {
    super(message);
    this.name = "PaymentModelError";
    this.code = code;
  }
}

export function getPaymentModelConfig(env = process.env) {
  const model = String(env.GHOST_PAYMENT_MODEL || "SANDBOX").trim().toUpperCase();
  if (!PAYMENT_MODELS.has(model)) {
    throw new PaymentModelError("Unsupported GHOST_PAYMENT_MODEL", "INVALID_PAYMENT_MODEL");
  }
  return Object.freeze({
    model,
    liveMoneyEnabled: false,
    provider: env.PAYMENT_PROVIDER || null,
    providerApproved: env.PAYMENT_PROVIDER_APPROVED === "true",
    complianceApproved: env.PAYMENT_COMPLIANCE_APPROVED === "true",
    closedLoopLegalEntityId: env.CLOSED_LOOP_LEGAL_ENTITY_ID || null,
  });
}

export function validateMerchantForModel(merchant, config) {
  if (!merchant || typeof merchant !== "object") {
    throw new PaymentModelError("Merchant profile is required", "MERCHANT_PROFILE_REQUIRED");
  }
  if (!merchant.legalEntityId || typeof merchant.legalEntityId !== "string") {
    throw new PaymentModelError("Merchant must have a verified legal-entity reference", "LEGAL_ENTITY_REQUIRED");
  }
  if (merchant.kycStatus !== "approved") {
    throw new PaymentModelError("Merchant onboarding is not approved", "MERCHANT_KYC_NOT_APPROVED");
  }

  if (config.model === "SINGLE_ENTITY_CLOSED_LOOP") {
    if (!config.closedLoopLegalEntityId || merchant.legalEntityId !== config.closedLoopLegalEntityId) {
      throw new PaymentModelError("Closed-loop mode permits only services supplied by the configured same legal entity", "CLOSED_LOOP_ENTITY_MISMATCH");
    }
    if (merchant.isIndependentThirdParty === true) {
      throw new PaymentModelError("Independent third-party merchants are not allowed in closed-loop mode", "THIRD_PARTY_NOT_ALLOWED");
    }
    return true;
  }

  if (config.model === "TSP_MARKETPLACE") {
    if (!config.complianceApproved) {
      throw new PaymentModelError("The exact payment model and funds flow require documented compliance approval", "COMPLIANCE_NOT_APPROVED");
    }
    if (!config.providerApproved || !config.provider || merchant.paOnboardingStatus !== "approved") {
      throw new PaymentModelError("Payment provider and this merchant must be formally approved", "PA_OR_MERCHANT_NOT_APPROVED");
    }
    return true;
  }

  throw new PaymentModelError("Sandbox mode does not authorise merchant money movement", "SANDBOX_ONLY");
}

export function assertLivePaymentsDisabled(config = getPaymentModelConfig()) {
  if (config.liveMoneyEnabled !== false) {
    throw new PaymentModelError("Live payment activation requires a separately reviewed provider implementation", "LIVE_IMPLEMENTATION_ABSENT");
  }
  throw new PaymentModelError("Ghost Club currently supports simulation only; no real funds may be collected, held, routed, or settled", "LIVE_PAYMENTS_DISABLED");
}

export function assertNoPlatformCustody(operation) {
  const forbidden = new Set(["hold_funds", "pool_funds", "route_funds", "settle_merchant", "cashout", "member_transfer"]);
  if (forbidden.has(String(operation || "").toLowerCase())) {
    throw new PaymentModelError("This operation must be performed only by an appropriately authorised provider under an approved agreement", "PROVIDER_OPERATION_REQUIRED");
  }
  return true;
}
