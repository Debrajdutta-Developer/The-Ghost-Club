import test from "node:test";
import assert from "node:assert/strict";
import {
  getPaymentModelConfig,
  validateMerchantForModel,
  assertLivePaymentsDisabled,
  assertNoPlatformCustody,
  PaymentModelError,
} from "../src/payments/payment-model.js";

const merchant = {
  id: "merchant_demo_01",
  legalEntityId: "entity_demo_01",
  kycStatus: "approved",
  paOnboardingStatus: "approved",
  isIndependentThirdParty: false,
};

test("defaults to sandbox and never enables live money", () => {
  const config = getPaymentModelConfig({});
  assert.equal(config.model, "SANDBOX");
  assert.equal(config.liveMoneyEnabled, false);
  assert.throws(() => assertLivePaymentsDisabled(config), PaymentModelError);
});

test("rejects unknown payment model", () => {
  assert.throws(() => getPaymentModelConfig({ GHOST_PAYMENT_MODEL: "BYPASS" }), { code: "INVALID_PAYMENT_MODEL" });
});

test("closed-loop accepts only the configured same legal entity", () => {
  const config = { model: "SINGLE_ENTITY_CLOSED_LOOP", closedLoopLegalEntityId: "entity_demo_01" };
  assert.equal(validateMerchantForModel(merchant, config), true);
  assert.throws(() => validateMerchantForModel({ ...merchant, legalEntityId: "other_entity" }, config), { code: "CLOSED_LOOP_ENTITY_MISMATCH" });
});

test("closed-loop rejects independent third-party merchants", () => {
  const config = { model: "SINGLE_ENTITY_CLOSED_LOOP", closedLoopLegalEntityId: "entity_demo_01" };
  assert.throws(() => validateMerchantForModel({ ...merchant, isIndependentThirdParty: true }, config), { code: "THIRD_PARTY_NOT_ALLOWED" });
});

test("TSP requires compliance, provider, and per-merchant PA onboarding approval", () => {
  const config = {
    model: "TSP_MARKETPLACE",
    provider: "approved-pa-reference",
    providerApproved: true,
    complianceApproved: true,
  };
  assert.equal(validateMerchantForModel(merchant, config), true);
  assert.throws(() => validateMerchantForModel({ ...merchant, paOnboardingStatus: "pending" }, config), { code: "PA_OR_MERCHANT_NOT_APPROVED" });
  assert.throws(() => validateMerchantForModel(merchant, { ...config, providerApproved: false }), { code: "PA_OR_MERCHANT_NOT_APPROVED" });
  assert.throws(() => validateMerchantForModel(merchant, { ...config, complianceApproved: false }), { code: "COMPLIANCE_NOT_APPROVED" });
});

test("all models require approved merchant KYC and a legal-entity reference", () => {
  const config = {
    model: "TSP_MARKETPLACE",
    provider: "approved-pa-reference",
    providerApproved: true,
    complianceApproved: true,
  };
  assert.throws(() => validateMerchantForModel({ ...merchant, kycStatus: "pending" }, config), { code: "MERCHANT_KYC_NOT_APPROVED" });
  assert.throws(() => validateMerchantForModel({ ...merchant, legalEntityId: null }, config), { code: "LEGAL_ENTITY_REQUIRED" });
});

test("platform cannot hold, pool, route, settle, cash out, or transfer funds", () => {
  for (const operation of ["hold_funds", "pool_funds", "route_funds", "settle_merchant", "cashout", "member_transfer"]) {
    assert.throws(() => assertNoPlatformCustody(operation), { code: "PROVIDER_OPERATION_REQUIRED" });
  }
  assert.equal(assertNoPlatformCustody("create_checkout_ui"), true);
});
