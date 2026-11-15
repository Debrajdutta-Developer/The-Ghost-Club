const n=Number(process.argv[2]||1000);
if(!Number.isInteger(n)||n<1||n>100000)throw new Error("Usage: node scripts/payment-stress.js [1..100000]");

const users=new Map([[1,{balance:0}]]);
const references=new Set();
const t0=performance.now();
for(let i=1;i<=n;i++){
 const reference="STRESS-"+i;
 if(references.has(reference))throw new Error("Duplicate reference accepted");
 references.add(reference);
 const user=users.get(1);
 user.balance+=1;
}
const balance=users.get(1).balance;
if(balance!==n||references.size!==n)throw new Error("In-memory ledger invariant failed");
const elapsedMs=Number((performance.now()-t0).toFixed(1));
console.log(JSON.stringify({ok:true,mode:"in-memory-ledger-invariant-only",transactions:n,balance,elapsedMs},null,2));
