import crypto from "node:crypto";
import { IssuerAdapter } from "./issuer-adapter.js";
/** Demo only. No card network, real funds, merchant authorisation or ATM access. */
export class SandboxIssuerAdapter extends IssuerAdapter {
  async issueDebitCard({userId}) {
    return {issuerCode:"GHOST_SANDBOX",issuerCustomerRef:"sandbox_customer_"+userId,
      issuerCardRef:"sandbox_card_"+crypto.randomUUID(),productType:"DEBIT",
      cardNetwork:"SANDBOX",cardStatus:"ACTIVE",environment:"SANDBOX",cardLast4:null,currency:"INR"};
  }
  async getCardStatus({cardStatus}) { return {cardStatus,environment:"SANDBOX"}; }
  async updateControls({controls}) { return {...controls,environment:"SANDBOX"}; }
  async getTransactions() { return []; }
}
export function getIssuerAdapter() {
  if ((process.env.CARD_ISSUER_MODE || "sandbox") === "sandbox") return new SandboxIssuerAdapter();
  throw new Error("Production issuer adapter unavailable until a contracted issuer is integrated");
}
