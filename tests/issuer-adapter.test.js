import test from "node:test";
import assert from "node:assert/strict";
import { MockIssuerAdapter, PaymentAdapterError } from "../src/payments/issuer-adapter.js";

const env = { NODE_ENV: "test", PAYMENT_MODE: "sandbox" };
const base = {
  memberId: "member-1", merchantId: "club-1", merchantName: "Ghost Club Main",
  reference: "checkout-test-001", grossAmountMinor: 50_000,
  discountAmountMinor: 5_000, currency: "INR"
};

test("mock issuer is blocked in production or outside sandbox mode", () => {
  assert.throws(() => new MockIssuerAdapter({ env: { NODE_ENV: "production", PAYMENT_MODE: "sandbox" } }), PaymentAdapterError);
  assert.throws(() => new MockIssuerAdapter({ env: { NODE_ENV: "test", PAYMENT_MODE: "live" } }), PaymentAdapterError);
});

test("creates an opaque short-lived QR and returns the discounted payable amount", async () => {
  const adapter = new MockIssuerAdapter({ env });
  const session = await adapter.createCheckoutSession(base);
  assert.equal(session.payableAmountMinor, 45_000);
  assert.equal(session.mode, "SIMULATION_ONLY");
  assert.ok(session.qrPayload.length >= 30);
  const scanned = await adapter.inspectQr(session.qrPayload);
  assert.equal(scanned.payableAmountMinor, 45_000);
  assert.equal(scanned.merchantName, "Ghost Club Main");
});

test("rejects a different member and prevents duplicate approval", async () => {
  const adapter = new MockIssuerAdapter({ env });
  const session = await adapter.createCheckoutSession(base);
  await assert.rejects(() => adapter.simulateIssuerApproval({ sessionId: session.id, memberId: "member-2" }), /different member/);
  const approved = await adapter.simulateIssuerApproval({ sessionId: session.id, memberId: "member-1" });
  assert.equal(approved.status, "SIMULATED_APPROVED");
  assert.match(approved.notice, /No funds moved/);
  await assert.rejects(() => adapter.simulateIssuerApproval({ sessionId: session.id, memberId: "member-1" }), /no longer pending/);
});

test("expires QR sessions", async () => {
  let now = 1_000_000;
  const adapter = new MockIssuerAdapter({ env, clock: () => now, ttlMs: 10_000 });
  const session = await adapter.createCheckoutSession(base);
  now += 10_001;
  await assert.rejects(() => adapter.inspectQr(session.qrPayload), /expired/);
});

test("refuses to simulate P2P, cash-out or a real wallet balance", async () => {
  const adapter = new MockIssuerAdapter({ env });
  await assert.rejects(() => adapter.transfer(), /authorised issuer/);
  await assert.rejects(() => adapter.cashOut(), /authorised issuer/);
  await assert.rejects(() => adapter.getWalletBalance(), /real-money wallet/);
});

test("verifies sandbox webhook signatures with constant-time comparison", () => {
  const adapter = new MockIssuerAdapter({ env, webhookSecret: "test-secret-at-least-16" });
  const body = JSON.stringify({ event: "checkout.simulated" });
  const signature = adapter.signSandboxWebhook(body);
  assert.equal(adapter.verifySandboxWebhook(body, signature), true);
  assert.equal(adapter.verifySandboxWebhook(body + " ", signature), false);
});
