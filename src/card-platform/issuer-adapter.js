/**
 * Production implementations must be supplied by the contracted regulated issuer.
 * Never collect or persist PAN, CVV, PIN, OTP or internet-banking credentials here.
 */
export class IssuerAdapter {
  async issueDebitCard() { throw new Error("No contracted issuer adapter configured"); }
  async getCardStatus() { throw new Error("No contracted issuer adapter configured"); }
  async updateControls() { throw new Error("No contracted issuer adapter configured"); }
  async getTransactions() { throw new Error("No contracted issuer adapter configured"); }
}
