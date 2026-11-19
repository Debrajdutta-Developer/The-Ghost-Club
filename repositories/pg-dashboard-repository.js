import { query } from "../db-pg.js";

async function accessibleOrgIds(userId, role) {
  if (role === "ADMIN") return null;
  const { rows } = await query(
    "SELECT DISTINCT c.descendant_id AS id FROM organization_closure c JOIN organization_memberships m ON m.organization_id=c.ancestor_id WHERE m.user_id=$1 AND m.status='ACTIVE' AND m.membership_role IN ('OWNER','MANAGER','STAFF')",
    [userId]
  );
  return rows.map(r => r.id);
}

function inClause(ids, offset=0) { return ids.map((_, i) => "$" + (i + 1 + offset)).join(","); }

export async function getDashboard(userId, role) {
  const orgIds = await accessibleOrgIds(userId, role);
  const params = orgIds ? orgIds : [];
  const filter = orgIds ? " WHERE organization_id IN (" + inClause(orgIds) + ")" : "";
  const memberFilter = orgIds ? " WHERE EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id=u.id AND m.organization_id IN (" + inClause(orgIds) + ") AND m.status='ACTIVE')" : "";
  const [orgs,members,inside,income,commission,expenses,entries,daily] = await Promise.all([
    query("SELECT COUNT(*)::int AS count FROM organizations" + filter, params),
    query("SELECT COUNT(DISTINCT u.id)::int AS count FROM users u" + memberFilter, params),
    query("SELECT COUNT(*)::int AS count FROM organization_access_logs" + (filter ? filter + " AND" : " WHERE") + " exit_at IS NULL", params),
    query("SELECT COALESCE(SUM(gross_amount_minor),0)::bigint AS amount FROM service_redemptions" + (filter ? filter + " AND" : " WHERE") + " status='COMPLETED'", params),
    query("SELECT COALESCE(SUM(commission_amount_minor),0)::bigint AS amount FROM platform_commissions" + (filter ? filter + " AND" : " WHERE") + " status='EARNED'", params),
    query("SELECT COALESCE(SUM(amount_minor),0)::bigint AS amount FROM expenses" + filter, params),
    query("SELECT COUNT(*)::int AS count FROM organization_access_logs" + filter, params),
    query(
      "SELECT day::date AS day, COALESCE(service_income,0)::bigint AS service_income, COALESCE(expense_amount,0)::bigint AS expense_amount, COALESCE(entry_count,0)::int AS entry_count FROM (SELECT generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, INTERVAL '1 day') AS day) d LEFT JOIN (SELECT created_at::date AS day, SUM(gross_amount_minor) AS service_income FROM service_redemptions WHERE status='COMPLETED'" + (orgIds ? " AND organization_id IN (" + inClause(orgIds,0) + ")" : "") + " GROUP BY created_at::date) s USING(day) LEFT JOIN (SELECT occurred_at::date AS day, SUM(amount_minor) AS expense_amount FROM expenses" + (orgIds ? " WHERE organization_id IN (" + inClause(orgIds,orgIds.length) + ")" : "") + " GROUP BY occurred_at::date) e USING(day) LEFT JOIN (SELECT entry_at::date AS day, COUNT(*) AS entry_count FROM organization_access_logs" + (orgIds ? " WHERE organization_id IN (" + inClause(orgIds,orgIds.length*2) + ")" : "") + " GROUP BY entry_at::date) a USING(day) ORDER BY day",
      orgIds ? [...orgIds,...orgIds,...orgIds] : []
    )
  ]);
  return {
    scope: role === "ADMIN" ? "PLATFORM" : "ORGANIZATION_TREE",
    stats: {
      organizations:Number(orgs.rows[0].count),
      members:Number(members.rows[0].count),
      inside:Number(inside.rows[0].count),
      entries:Number(entries.rows[0].count),
      serviceIncomeMinor:Number(income.rows[0].amount),
      platformCommissionMinor:Number(commission.rows[0].amount),
      expensesMinor:Number(expenses.rows[0].amount),
      netAfterCommissionAndExpenses:Number(income.rows[0].amount)-Number(commission.rows[0].amount)-Number(expenses.rows[0].amount)
    },
    daily:daily.rows.map(r=>({day:r.day,serviceIncomeMinor:Number(r.service_income),expenseAmountMinor:Number(r.expense_amount),entryCount:Number(r.entry_count) }))
  };
}

export async function createExpense(userId, organizationId, input) {
  const { rows:access }=await query("SELECT 1 FROM organization_memberships WHERE organization_id=$1 AND user_id=$2 AND status='ACTIVE' AND membership_role IN ('OWNER','MANAGER')",[organizationId,userId]);
  if(!access.length){const e=new Error("Organization access denied");e.code="FORBIDDEN";throw e;}
  const { rows }=await query("INSERT INTO expenses(organization_id,entered_by_user_id,amount_minor,currency,category,description,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,organization_id,amount_minor,currency,category,description,occurred_at,created_at",[organizationId,userId,input.amountMinor,input.currency,input.category,input.description||null,input.occurredAt||new Date().toISOString()]);
  return rows[0];
}

export async function listExpenses(userId, role, organizationId=null) {
  let sql="SELECT e.id,e.organization_id,e.amount_minor,e.currency,e.category,e.description,e.occurred_at,e.created_at FROM expenses e";
  const params=[];
  if(role!=="ADMIN"){sql+=" JOIN organization_memberships m ON m.organization_id=e.organization_id WHERE m.user_id=$1 AND m.status='ACTIVE' AND m.membership_role IN ('OWNER','MANAGER','STAFF')";params.push(userId);}
  else if(organizationId){sql+=" WHERE e.organization_id=$1";params.push(organizationId);}
  if(role!=="ADMIN" && organizationId){sql+=" AND e.organization_id=$"+(params.length+1);params.push(organizationId);}
  sql+=" ORDER BY e.occurred_at DESC LIMIT 200";
  const {rows}=await query(sql,params);
  return rows;
}