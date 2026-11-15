import test from "node:test";
import assert from "node:assert/strict";
import {SandboxIssuerAdapter,getIssuerAdapter} from "../src/card-platform/sandbox-issuer.js";

test("sandbox adapter returns a demo profile without payment credentials",async()=>{
 const adapter=new SandboxIssuerAdapter();
 const card=await adapter.issueDebitCard({userId:"member-test-1"});
 assert.equal(card.productType,"DEBIT");
 assert.equal(card.environment,"SANDBOX");
 assert.equal(card.cardNetwork,"SANDBOX");
 assert.equal(card.cardLast4,null);
 for(const forbidden of ["pan","cardNumber","cvv","pin","otp"]) assert.equal(forbidden in card,false);
});

test("production mode refuses to pretend a real issuer exists",()=>{
 const previous=process.env.CARD_ISSUER_MODE;
 process.env.CARD_ISSUER_MODE="production";
 try{assert.throws(()=>getIssuerAdapter(),/contracted issuer/);}
 finally{if(previous===undefined)delete process.env.CARD_ISSUER_MODE;else process.env.CARD_ISSUER_MODE=previous;}
});
