import crypto from "node:crypto";
import { query, transaction } from "../db-pg.js";
import { randomCode, hashValue } from "../utils.js";
import { hashPassword } from "../auth.js";

export async function createMainClubApplication(input) {
  const slug = input.proposedSlug.toLowerCase().trim();
  const exists = await query("SELECT id FROM organizations WHERE slug=$1 UNION ALL SELECT id FROM organization_applications WHERE proposed_slug=$1 AND status='PENDING' LIMIT 1",[slug]);
  if (exists.rowCount) { const e=new Error("Club slug is already in use or pending approval"); e.code="SLUG_EXISTS"; throw e; }
  const { rows } = await query("INSERT INTO organization_applications (application_type,proposed_name,proposed_slug,contact_email,contact_phone,country_code,status) VALUES('MAIN_CLUB',$1,$2,$3,$4,$5,'PENDING') RETURNING *",[input.proposedName.trim(),slug,input.contactEmail.toLowerCase(),input.contactPhone||null,input.countryCode.toUpperCase()]);
  return rows[0];
}

export async function createSubClubApplication(userId,parentOrgId,input) {
  const parent=await query("SELECT id FROM organizations WHERE id=$1 AND status='ACTIVE' AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=$1 AND m.user_id=$2 AND m.membership_role IN ('OWNER','MANAGER') AND m.status='ACTIVE')",[parentOrgId,userId]);
  if(!parent.rowCount){const e=new Error("You are not authorized to create a sub-club under this organization");e.code="FORBIDDEN";throw e;}
  const slug=input.proposedSlug.toLowerCase().trim();
  const exists=await query("SELECT id FROM organizations WHERE slug=$1 UNION ALL SELECT id FROM organization_applications WHERE proposed_slug=$1 AND status='PENDING' LIMIT 1",[slug]);
  if(exists.rowCount){const e=new Error("Club slug is already in use or pending approval");e.code="SLUG_EXISTS";throw e;}
  const {rows}=await query("INSERT INTO organization_applications (applicant_user_id,parent_organization_id,application_type,proposed_name,proposed_slug,contact_email,contact_phone,country_code,status) VALUES($1,$2,'SUB_CLUB',$3,$4,$5,$6,$7,'PENDING') RETURNING *",[userId,parentOrgId,input.proposedName.trim(),slug,input.contactEmail.toLowerCase(),input.contactPhone||null,input.countryCode.toUpperCase()]);
  return rows[0];
}

export async function listPendingApplications(){
 const {rows}=await query("SELECT a.*,u.full_name AS applicant_name FROM organization_applications a LEFT JOIN users u ON u.id=a.applicant_user_id WHERE a.status='PENDING' ORDER BY a.created_at ASC"); return rows;
}

export async function approveMainClub(applicationId,reviewerId){
 return transaction(async client=>{
  const a=await client.query("SELECT * FROM organization_applications WHERE id=$1 AND application_type='MAIN_CLUB' AND status='PENDING' FOR UPDATE",[applicationId]);
  if(!a.rowCount)throw new Error("Application not found or already reviewed");
  const app=a.rows[0]; let ownerUserId=app.applicant_user_id;
  if(!ownerUserId){
   const existing=await client.query("SELECT id FROM users WHERE email=$1 LIMIT 1",[app.contact_email.toLowerCase()]);
   if(existing.rowCount)ownerUserId=existing.rows[0].id;
   else { const placeholderPassword=crypto.randomBytes(32).toString("hex"); const created=await client.query("INSERT INTO users(role,email,phone,password_hash,full_name,designation) VALUES('ORG_OWNER',$1,$2,$3,$4,'Club Owner') RETURNING id",[app.contact_email.toLowerCase(),app.contact_phone||null,placeholderPassword,app.proposed_name+" Owner"]); ownerUserId=created.rows[0].id; }
  } else { await client.query("UPDATE users SET role='ORG_OWNER' WHERE id=$1 AND role IN ('MEMBER','ORG_OWNER')",[ownerUserId]); }
  const org=await client.query("INSERT INTO organizations(owner_user_id,organization_type,name,slug,country_code,base_currency,status,card_tier) VALUES($1,'MAIN_CLUB',$2,$3,$4,'INR','ACTIVE','BLACK') RETURNING *",[ownerUserId,app.proposed_name,app.proposed_slug,app.country_code]);
  const orgId=org.rows[0].id;
  const ownerInviteCode=randomCode("OWNER");
  await client.query("INSERT INTO invites_pg(code_hash,full_name,designation,email,phone,watermark_id,expires_at,organization_id,invited_by_user_id,invite_type) VALUES($1,$2,'Club Owner',$3,$4,$5,now()+interval '7 days',$6,$7,'ORG_OWNER')",[hashValue(ownerInviteCode),app.proposed_name+" Owner",""+app.contact_email.toLowerCase(),app.contact_phone||null,randomCode("WM"),orgId,reviewerId]);
  await client.query("INSERT INTO organization_closure(ancestor_id,descendant_id,depth) VALUES($1,$1,0) ON CONFLICT DO NOTHING",[orgId]);
  await client.query("INSERT INTO organization_memberships(organization_id,user_id,membership_role,status) VALUES($1,$2,'OWNER','ACTIVE') ON CONFLICT DO NOTHING",[orgId,ownerUserId]);
  await client.query("INSERT INTO membership_cards(user_id,organization_id,card_tier,card_number) VALUES($1,$2,'BLACK',$3)",[ownerUserId,orgId,randomCode("BLACK")]);
  await client.query("UPDATE organization_applications SET status='APPROVED',reviewed_by_user_id=$1,reviewed_at=now() WHERE id=$2",[reviewerId,applicationId]);
  return {...org.rows[0],ownerInviteCode};
 });
}


export async function listPendingSubClubApplications(parentOrganizationId, ownerUserId) {
  const { rows: access } = await query(
    "SELECT 1 FROM organization_memberships WHERE organization_id=$1 AND user_id=$2 AND membership_role='OWNER' AND status='ACTIVE'",
    [parentOrganizationId, ownerUserId]
  );
  if (!access.length) { const e=new Error("Only the direct parent owner can review sub-club applications"); e.code="FORBIDDEN"; throw e; }
  const { rows } = await query(
    "SELECT a.*, u.full_name AS applicant_name FROM organization_applications a LEFT JOIN users u ON u.id=a.applicant_user_id WHERE a.parent_organization_id=$1 AND a.application_type='SUB_CLUB' AND a.status='PENDING' ORDER BY a.created_at ASC",
    [parentOrganizationId]
  );
  return rows;
}

export async function approveSubClub(applicationId, parentOrganizationId, reviewerId) {
  return transaction(async client => {
    const parent = await client.query(
      "SELECT id, owner_user_id FROM organizations WHERE id=$1 AND status='ACTIVE' FOR UPDATE",
      [parentOrganizationId]
    );
    if (!parent.rowCount || String(parent.rows[0].owner_user_id) !== String(reviewerId)) {
      const e=new Error("Only the direct parent club owner can approve this application"); e.code="FORBIDDEN"; throw e;
    }
    const appResult = await client.query(
      "SELECT * FROM organization_applications WHERE id=$1 AND parent_organization_id=$2 AND application_type='SUB_CLUB' AND status='PENDING' FOR UPDATE",
      [applicationId,parentOrganizationId]
    );
    if (!appResult.rowCount) throw new Error("Sub-club application not found or already reviewed");
    const app=appResult.rows[0];
    let ownerUserId;
    const existing=await client.query("SELECT id FROM users WHERE email=$1 LIMIT 1",[app.contact_email.toLowerCase()]);
    if (existing.rowCount) {
      ownerUserId=existing.rows[0].id;
      await client.query("UPDATE users SET role='ORG_OWNER' WHERE id=$1 AND role IN ('MEMBER','ORG_OWNER')",[ownerUserId]);
    } else {
      const placeholder=crypto.randomBytes(32).toString("hex");
      const created=await client.query(
        "INSERT INTO users(role,email,phone,password_hash,full_name,designation) VALUES('ORG_OWNER',$1,$2,$3,$4,'Sub-Club Owner') RETURNING id",
        [app.contact_email.toLowerCase(),app.contact_phone||null,placeholder,app.proposed_name+" Owner"]
      );
      ownerUserId=created.rows[0].id;
    }
    const createdOrg=await client.query(
      "INSERT INTO organizations(parent_organization_id,owner_user_id,organization_type,name,slug,country_code,base_currency,status,card_tier) VALUES($1,$2,'SUB_CLUB',$3,$4,$5,'INR','ACTIVE','GOLD') RETURNING *",
      [parentOrganizationId,ownerUserId,app.proposed_name,app.proposed_slug,app.country_code]
    );
    const childId=createdOrg.rows[0].id;
    await client.query(
      "INSERT INTO organization_closure(ancestor_id,descendant_id,depth) SELECT ancestor_id,$1,depth+1 FROM organization_closure WHERE descendant_id=$2 UNION ALL SELECT $1,$1,0",
      [childId,parentOrganizationId]
    );
    await client.query(
      "INSERT INTO organization_memberships(organization_id,user_id,membership_role,status) VALUES($1,$2,'OWNER','ACTIVE')",
      [childId,ownerUserId]
    );
    await client.query(
      "INSERT INTO membership_cards(user_id,organization_id,card_tier,card_number) VALUES($1,$2,'GOLD',$3)",
      [ownerUserId,childId,randomCode("GOLD")]
    );
    const ownerInviteCode=randomCode("OWNER");
    await client.query(
      "INSERT INTO invites_pg(code_hash,full_name,designation,email,phone,watermark_id,expires_at,organization_id,invited_by_user_id,invite_type) VALUES($1,$2,'Sub-Club Owner',$3,$4,$5,now()+interval '7 days',$6,$7,'ORG_OWNER')",
      [hashValue(ownerInviteCode),app.proposed_name+" Owner",app.contact_email.toLowerCase(),app.contact_phone||null,randomCode("WM"),childId,reviewerId]
    );
    await client.query(
      "UPDATE organization_applications SET status='APPROVED',reviewed_by_user_id=$1,reviewed_at=now() WHERE id=$2",
      [reviewerId,applicationId]
    );
    return {...createdOrg.rows[0],ownerInviteCode};
  });
}

export async function rejectApplication(applicationId,reviewerId,note=""){
 const {rows}=await query("UPDATE organization_applications SET status='REJECTED',reviewed_by_user_id=$1,reviewed_at=now(),review_note=$2 WHERE id=$3 AND status='PENDING' RETURNING *",[reviewerId,note||null,applicationId]);
 if(!rows[0])throw new Error("Application not found or already reviewed"); return rows[0];
}

export async function organizationAccess(userId,organizationId){
 const {rows}=await query("SELECT 1 FROM organization_closure c JOIN organization_memberships m ON m.organization_id=c.ancestor_id WHERE c.descendant_id=$1 AND m.user_id=$2 AND m.status='ACTIVE' AND m.membership_role IN ('OWNER','MANAGER','STAFF')",[organizationId,userId]);
 return Boolean(rows[0]);
}

export async function redeemOwnerInvite(inviteCode,password){
 return transaction(async client=>{
  const i=await client.query("SELECT * FROM invites_pg WHERE code_hash=$1 AND invite_type='ORG_OWNER' AND redeemed_at IS NULL AND expires_at>now() FOR UPDATE",[hashValue(inviteCode.trim().toUpperCase())]);
  if(!i.rowCount){const e=new Error("Owner invitation is invalid, expired, or already redeemed");e.code="INVITE_INVALID";throw e;}
  const invite=i.rows[0];
  const existing=await client.query("SELECT id FROM users WHERE email=$1 LIMIT 1",[invite.email.toLowerCase()]);
  let userId;
  if(existing.rowCount){
    userId=existing.rows[0].id;
    await client.query("UPDATE users SET role='ORG_OWNER',password_hash=$1 WHERE id=$2",[hashPassword(password),userId]);
  } else {
    const created=await client.query("INSERT INTO users(role,email,phone,password_hash,full_name,designation) VALUES('ORG_OWNER',$1,$2,$3,$4,'Club Owner') RETURNING id",[invite.email.toLowerCase(),invite.phone,hashPassword(password),invite.full_name]);
    userId=created.rows[0].id;
  }
  await client.query("UPDATE organization_memberships SET user_id=$1 WHERE organization_id=$2 AND membership_role='OWNER' AND user_id <> $1",[userId,invite.organization_id]);
  await client.query("UPDATE membership_cards SET user_id=$1 WHERE organization_id=$2 AND card_tier='BLACK' AND user_id <> $1",[userId,invite.organization_id]);
  await client.query("UPDATE invites_pg SET redeemed_at=now() WHERE id=$1",[invite.id]);
  const user=await client.query("SELECT * FROM users WHERE id=$1",[userId]);
  return user.rows[0];
 });
}
