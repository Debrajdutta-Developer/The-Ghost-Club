import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const n=Number(process.argv[2]||1000);
if(!Number.isInteger(n)||n<1||n>100000)throw new Error("Usage: node scripts/payment-stress.js [1..100000]");

const file=path.join(os.tmpdir(),"ghost-club-payment-stress-"+crypto.randomUUID()+".db");
process.env.DB_FILE=file;

const {db,transaction}=await import("../db.js");

try{
  const t0=performance.now();
  const user=db.prepare(
    "INSERT INTO users(role,email,password_hash,full_name,coin_balance) VALUES('MEMBER',?,?,?,?)"
  ).run("stress-"+crypto.randomUUID()+"@test.local","x","Stress User",0);
  const memberId=Number(user.lastInsertRowid);

  const insert=db.prepare(
    "INSERT INTO wallet_transactions(member_id,type,amount,balance_after,reference,note) VALUES(?,?,?,?,?,?)"
  );

  for(let i=1;i<=n;i++){
    transaction(()=>{
      const row=db.prepare("SELECT coin_balance FROM users WHERE id=?").get(memberId);
      const next=row.coin_balance+1;
      db.prepare("UPDATE users SET coin_balance=? WHERE id=?").run(next,memberId);
      insert.run(memberId,"PAYMENT_TOPUP",1,next,"STRESS-"+i,"signed sandbox payment");
    });
  }

  const balance=db.prepare("SELECT coin_balance FROM users WHERE id=?").get(memberId).coin_balance;
  const count=db.prepare("SELECT COUNT(*) c FROM wallet_transactions WHERE member_id=?").get(memberId).c;
  const elapsed=(performance.now()-t0).toFixed(1);

  if(balance!==n||count!==n){
    throw new Error(`Integrity failure: balance=${balance}, transactions=${count}, expected=${n}`);
  }

  console.log(JSON.stringify({
    ok:true,
    transactions:n,
    balance,
    elapsedMs:Number(elapsed),
    throughput:Number((n/(Number(elapsed)/1000)).toFixed(2))
  },null,2));
}finally{
  db.close();
  fs.rmSync(file,{force:true});
}
