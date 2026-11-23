import dotenv from "dotenv";
import { AsyncLocalStorage } from "node:async_hooks";
import pg from "pg";
dotenv.config();

const {Pool,types}=pg;
types.setTypeParser(20,v=>Number.parseInt(v,10));
const connectionString=process.env.DATABASE_URL;
if(!connectionString)throw new Error("DATABASE_URL is required for PostgreSQL runtime.");
export const pool=new Pool({connectionString,max:Number(process.env.PG_POOL_MAX||10),idleTimeoutMillis:30000,connectionTimeoutMillis:10000,application_name:"the-ghost-club"});
pool.on("error",e=>console.error("[postgres] idle client error:",e));
const txContext=new AsyncLocalStorage();

function normalizeSql(sql){
 let out=sql.replace(/datetime\('now'\)/gi,"NOW()");
 out=out.replace(/datetime\('now','-13 days'\)/gi,"NOW() - INTERVAL '13 days'");
 out=out.replace(/datetime\(([^()]+)\)/gi,"$1");
 out=out.replace(/date\('now'\)/gi,"CURRENT_DATE");
 out=out.replace(/date\(([^()]+)\)/gi,"DATE($1)");
 out=out.replace(/\bactive=1\b/gi,"active=TRUE").replace(/\bactive=0\b/gi,"active=FALSE");
 let n=0; return out.replace(/\?/g,()=>"$"+(++n));
}
async function execute(sql,params){const client=txContext.getStore()||pool;return client.query(normalizeSql(sql),params);}
export const db={prepare(sql){return{
 async get(...p){const r=await execute(sql,p);return r.rows[0]??undefined;},
 async all(...p){const r=await execute(sql,p);return r.rows;},
 async run(...p){let q=normalizeSql(sql);if(/^\s*INSERT\s+INTO\s+/i.test(q)&&!/\bRETURNING\b/i.test(q))q+=" RETURNING id";const r=await (txContext.getStore()||pool).query(q,p);return{changes:r.rowCount,lastInsertRowid:r.rows[0]?.id===undefined?undefined:Number(r.rows[0].id)};}
};}};
export async function transaction(work){const client=await pool.connect();try{await client.query("BEGIN");const result=await txContext.run(client,work);await client.query("COMMIT");return result;}catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}finally{client.release();}}
export async function audit(actorUserId,action,entityType,entityId,metadata=null){await db.prepare("INSERT INTO audit_logs(actor_user_id,action,entity_type,entity_id,metadata_json) VALUES(?,?,?,?,?)").run(actorUserId??null,action,entityType,entityId??null,metadata?JSON.stringify(metadata):null);}
export async function closeDatabase(){await pool.end();}
