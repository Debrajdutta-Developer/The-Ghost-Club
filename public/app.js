const API_BASE=(window.GHOST_API_BASE||"").replace(/\/$/,"");
let token=localStorage.getItem("ghost_token"),role=localStorage.getItem("ghost_role"),currentUser=null;
function apiUrl(path){return API_BASE+path;}
function consumeOAuthToken(){const p=new URLSearchParams(location.search),oauthToken=p.get("oauth_token");if(!oauthToken)return false;token=oauthToken;role=null;currentUser=null;localStorage.setItem("ghost_token",token);localStorage.removeItem("ghost_role");history.replaceState({},document.title,location.pathname+location.hash);return true;}
const $=s=>document.querySelector(s);
function openModal(html){$("#auth").innerHTML=html;$("#modal").classList.remove("hidden")}function closeModal(){$("#modal").classList.add("hidden")}
function openAuth(type){
  if(type==="branch") return openModal(branchLoginForm());
  openModal(loginForm(type,type==="admin"?"Secure Portal":"Member Access",type==="admin"?"Super Admin":"Black Card Member"));
}
function branchLoginForm(){return `<div class="form"><p class="eyebrow">THE GHOST CLUB</p><h2>Branch Access</h2><p>Authorized branch managers only.</p><form data-submit="branchLogin"><label>Club name</label><input id="branchClub" required><label>Manager contact</label><input id="branchContact" required><label>Password</label><input id="branchPass" type="password" minlength="8" required><button class="gold-btn">Authenticate branch</button></form><div id="status"></div></div>`}
async function branchLogin(e){e.preventDefault();$("#status").textContent="Authenticating…";try{const d=await api("/api/auth/branch-login",{method:"POST",body:JSON.stringify({clubName:$("#branchClub").value,managerContact:$("#branchContact").value,password:$("#branchPass").value})});setSession(d);closeModal();await renderDashboard()}catch(err){const status=$("#status");if(status)status.textContent=err.message;else alert("Sign-in succeeded, but the portal could not load: "+err.message)}}
function loginForm(type,title,sub){return `<div class="auth-grid"><div class="form"><p class="eyebrow">THE GHOST CLUB</p><h2>${title}</h2><p>${sub}. Public signup is disabled.</p><form data-submit="login" data-role="${type}"><label>Email</label><input id="email" type="email" required><label>Password</label><input id="password" type="password" required><button class="gold-btn">Authenticate</button></form>${type==="member"?`<div class="oauth-divider">OR</div><label>Invite code for first Google sign-in</label><input id="googleInvite" placeholder="GHOST-INV-..." autocomplete="off"><button type="button" class="ghost-btn" data-action="googleLogin">Continue with Google</button>`:""}<div id="status"></div></div><div class="panel"><h3>Invitation only</h3><p class="muted">Members require an active single-use invitation for first-time access. Existing members can sign in with Google.</p><button class="ghost-btn" data-action="showRegister">Redeem invite</button></div></div>`}
async function api(path,opts={}){opts.headers={...(opts.body&&typeof opts.body==="string"?{"Content-Type":"application/json"}:{}),...(opts.headers||{}),...(token?{Authorization:"Bearer "+token}:{})};let r;
 try{
  r=await fetch(apiUrl(path),opts);
 }catch(err){
  throw new Error(`Network error at ${path}: ${err.message}`);
 }const d=await r.json().catch(()=>({}));if(!r.ok){const error=Error(d.error||"Request failed");error.status=r.status;throw error}return d}
async function login(e,type){e.preventDefault();$("#status").textContent="Authenticating…";try{const d=await api(type==="admin"?"/api/auth/admin-login":"/api/auth/member-login",{method:"POST",body:JSON.stringify({email:$("#email").value,password:$("#password").value})});setSession(d);closeModal();await renderDashboard()}catch(err){const status=$("#status");if(status)status.textContent=err.message;else alert("Sign-in succeeded, but the portal could not load: "+err.message)}}
function setSession(d){token=d.token;role=d.user.role;currentUser=d.user;localStorage.setItem("ghost_token",token);localStorage.setItem("ghost_role",role)}
function showRegister(){openModal(`<div class="form"><p class="eyebrow">INVITE REDEMPTION</p><h2>Become a Member</h2><p>Only an active, single-use invitation can create a membership.</p><form data-submit="registerMember"><label>Invite code</label><input id="invite" required><label>Email</label><input id="regEmail" type="email" required><label>Phone</label><input id="phone" required><label>Password</label><input id="regPass" type="password" minlength="8" required><button class="gold-btn">Redeem invitation</button></form><div id="status"></div></div>`)}
async function registerMember(e){e.preventDefault();try{const d=await api("/api/auth/member-register",{method:"POST",body:JSON.stringify({inviteCode:$("#invite").value,email:$("#regEmail").value,phone:$("#phone").value,password:$("#regPass").value})});setSession(d);closeModal();await renderDashboard()}catch(err){const status=$("#status");if(status)status.textContent=err.message;else alert("Registration succeeded, but the portal could not load: "+err.message)}}
function ensureAdminButton(){
 if(!currentUser||role!=="ADMIN"||String(currentUser.email||"").toLowerCase()!=="debrajdutta200de@gmail.com")return;
 for(const host of [document.querySelector(".desktop-nav"),document.querySelector(".mobile-actions")]){
  if(!host||host.querySelector('[data-action="adminPanel"]'))continue;
  const button=document.createElement("button");button.type="button";button.className="gold-btn";button.dataset.action="adminPanel";button.textContent="Admin Panel";host.appendChild(button);
 }
}
async function renderDashboard(){
 if(!token)return;
 if(!currentUser){
  const verified=await api("/api/me");
  currentUser=verified.user;
 }
 if(!currentUser)throw Error("The server did not return a user profile.");
 role=currentUser.role;
 localStorage.setItem("ghost_role",role);
 ensureAdminButton();
 let root=document.getElementById("dashboard-root");
 if(!root){root=document.createElement("div");root.id="dashboard-root";document.body.appendChild(root)}
 $("#app").style.display="none";
 root.style.display="block";
 if(role==="ADMIN"){
  try{await renderPgAdmin(root)}
  catch(error){root.innerHTML=shell("Super Admin",'<div class="panel"><h3>Could not load platform dashboard</h3><p class="muted">'+escapeHtml(error.message||"Please retry in a moment.")+'</p><button class="gold-btn" data-action="retryDashboard">Retry</button></div>')}
 }
 else if(role==="ORG_OWNER"||role==="ORG_MANAGER"||role==="ORG_STAFF"){
  try{await renderOrgDashboard(root)}
  catch(error){root.innerHTML=shell("Club Dashboard",'<div class="panel"><h3>Could not load club dashboard</h3><p class="muted">'+escapeHtml(error.message||"Please retry in a moment.")+'</p><button class="gold-btn" data-action="retryDashboard">Retry</button></div>')}
 }
 else if(role==="MEMBER")await renderMember(root);
 else if(role==="BRANCH_MANAGER")renderBranch(root);
 else throw Error("This account role is not authorised for a dashboard.");
}
async function openAdminPanel(){
 if(!token)return openAuth("member");
 const verified=await api("/api/me");
 currentUser=verified.user;role=currentUser.role;
 if(role!=="ADMIN"||String(currentUser.email||"").toLowerCase()!=="debrajdutta200de@gmail.com")throw Error("Admin access is restricted.");
 let root=document.getElementById("dashboard-root");
 if(!root){root=document.createElement("div");root.id="dashboard-root";document.body.appendChild(root)}
 $("#app").style.display="none";root.style.display="block";
 try{await renderPgAdmin(root)}catch(error){root.innerHTML=shell("Super Admin",'<div class="panel"><h3>Could not load platform data</h3><p class="muted">'+escapeHtml(error.message||"Request failed")+'</p><button class="ghost-btn" data-action="retryDashboard">Retry</button></div>')}
}
function closeAdminPanel(){const root=document.getElementById("dashboard-root");if(root)root.style.display="none";$("#app").style.display=""}
function shell(title,content){return `<div class="dashboard"><div class="dash-head"><div><p class="eyebrow">THE GHOST CLUB · PRIVATE PORTAL</p><h2 style="font-family:Cinzel;margin:4px 0">${escapeHtml(title)}</h2></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ghost-btn" data-action="closeAdminPanel">Back to website</button><button class="ghost-btn" data-action="logout">Sign out</button></div></div>${content}</div>`}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>ch==="&"?"&amp;":ch==="<"?"&lt;":ch===">"?"&gt;":ch.charCodeAt(0)===34?"&quot;":"&#39;")}
function logout(){localStorage.removeItem("ghost_token");localStorage.removeItem("ghost_role");token=null;role=null;currentUser=null;location.reload()}

function moneyMinor(v,currency="INR"){const n=Number(v||0);return currency==="INR"?"₹"+(n/100).toLocaleString("en-IN",{minimumFractionDigits:2}):currency+" "+(n/100).toLocaleString("en-US",{minimumFractionDigits:2})}
function dashboardStats(d){const s=d.stats||{};return `<div class="stats"><div class="stat">Organizations<b>${s.organizations??0}</b></div><div class="stat">Members<b>${s.members??0}</b></div><div class="stat">Inside<b>${s.inside??0}</b></div><div class="stat">Entries<b>${s.entries??0}</b></div></div><div class="stats"><div class="stat">Service Income<b>${moneyMinor(s.serviceIncomeMinor)}</b></div><div class="stat">Platform 3%<b>${moneyMinor(s.platformCommissionMinor)}</b></div><div class="stat">Expenses<b>${moneyMinor(s.expensesMinor)}</b></div><div class="stat">Net<b>${moneyMinor(s.netAfterCommissionAndExpenses)}</b></div></div>`}
function dailyTable(d){const rows=d.daily||[];const max=Math.max(1,...rows.map(x=>Math.max(Number(x.serviceIncomeMinor||0),Number(x.expenseAmountMinor||0))));return `<div class="panel" style="margin-top:18px"><h3>30-Day Performance</h3><div class="mini-chart">${rows.map(x=>`<div class="chart-col" title="${escapeHtml(x.day)}"><div class="chart-bars"><i style="height:${Math.max(2,Math.round(Number(x.serviceIncomeMinor||0)/max*100))}%"></i><b style="height:${Math.max(2,Math.round(Number(x.expenseAmountMinor||0)/max*100))}%"></b></div><small>${escapeHtml(String(x.day).slice(5))}</small></div>`).join("")}</div><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Service Income</th><th>Expenses</th><th>Entries</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${escapeHtml(x.day)}</td><td>${moneyMinor(x.serviceIncomeMinor)}</td><td>${moneyMinor(x.expenseAmountMinor)}</td><td>${x.entryCount}</td></tr>`).join("")}</tbody></table></div></div>`}
async function renderPgAdmin(root){
 const d=await api("/api/admin/dashboard");
 let apps={applications:[]};
 try{apps=await api("/api/pg/admin/applications")}catch{}
 root.innerHTML=shell("Super Admin",dashboardStats(d)+dailyTable(d)+`
 <div class="panel" style="margin-top:18px"><h3>Club Applications</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Club</th><th>Type</th><th>Applicant</th><th>Status</th><th>Action</th></tr></thead><tbody>
 ${(apps.applications||[]).map(a=>`<tr><td>${escapeHtml(a.proposed_name)}</td><td>${escapeHtml(a.application_type)}</td><td>${escapeHtml(a.applicant_name||a.contact_email)}</td><td>${escapeHtml(a.status)}</td><td>${a.status==="PENDING"?`<button class="ghost-btn" data-action="approveApplication" data-id="${a.id}">Approve</button> <button class="ghost-btn" data-action="rejectApplication" data-id="${a.id}">Reject</button>`:"—"}</td></tr>`).join("")}</tbody></table></div></div>`);
}
async function approveApplication(id){
 try{const d=await api("/api/pg/admin/applications/"+encodeURIComponent(id)+"/approve",{method:"POST"});alert("Club approved. Owner invitation: "+d.organization.ownerInviteCode);await renderPgAdmin(document.getElementById("dashboard-root"))}
 catch(e){alert(e.message)}
}
async function rejectApplication(id){
 const note=prompt("Reason for rejection (optional):","");if(note===null)return;
 try{await api("/api/pg/admin/applications/"+encodeURIComponent(id)+"/reject",{method:"POST",body:JSON.stringify({note})});await renderPgAdmin(document.getElementById("dashboard-root"))}
 catch(e){alert(e.message)}
}
async function renderOrgDashboard(root){
 const card=await api("/api/member/card");
 const orgId=card.organization?.id||currentUser.organizationId;
 if(!orgId) throw Error("No organization is linked to this owner account.");
 const d=await api("/api/org/"+encodeURIComponent(orgId)+"/dashboard");
 const services=await api("/api/org/"+encodeURIComponent(orgId)+"/services").catch(()=>({services:[]}));
 const expenses=await api("/api/org/"+encodeURIComponent(orgId)+"/expenses").catch(()=>({expenses:[]}));
 const applications=role==="ORG_OWNER"?await api("/api/pg/org/"+encodeURIComponent(orgId)+"/applications").catch(()=>({applications:[]})):({applications:[]});
 root.innerHTML=shell("Club Owner Dashboard",dashboardStats(d)+dailyTable(d)+`
 <div class="panel-grid">
 <div class="panel"><h3>Sub-Club Applications</h3>
 <form class="form" data-submit="createSubClub"><input id="subName" placeholder="Proposed sub-club name" required><input id="subSlug" placeholder="unique-url-slug" pattern="[a-z0-9]+(-[a-z0-9]+)*" required><input id="subEmail" type="email" placeholder="Proposed owner's email" required><input id="subPhone" placeholder="Owner phone (optional)"><input id="subCountry" value="IN" maxlength="2" placeholder="Country code" required><button class="gold-btn">Submit sub-club application</button></form><div id="subAppOut"></div>
 <h4>Pending applications</h4><div class="table-wrap"><table class="data-table"><tbody>${(applications.applications||[]).map(a=>`<tr><td>${escapeHtml(a.proposed_name)}</td><td>${escapeHtml(a.contact_email)}</td><td><button class="gold-btn" data-action="approveSubApplication" data-org="${orgId}" data-id="${a.id}">Approve</button></td></tr>`).join("")||"<tr><td>No pending applications</td></tr>"}</tbody></table></div></div>
 <div class="panel"><h3>Services</h3><form class="form" data-submit="createService"><input id="serviceName" placeholder="Service / product name" required><input id="servicePrice" type="number" min="1" placeholder="Coin price" required><input id="serviceDesc" placeholder="Description"><button class="gold-btn">Add service</button></form><div id="serviceOut"></div><div class="table-wrap" style="margin-top:15px"><table class="data-table"><tbody>${(services.services||[]).map(s=>`<tr><td>${escapeHtml(s.name)}</td><td>${s.price_coins} coins</td><td>${s.active?"ACTIVE":"OFF"}</td></tr>`).join("")}</tbody></table></div></div>
 <div class="panel"><h3>Manual Expense</h3><form class="form" data-submit="createExpense"><input id="expenseAmount" type="number" min="1" step="0.01" placeholder="Amount in ₹" required><input id="expenseCategory" placeholder="Category" required><input id="expenseDesc" placeholder="Description"><button class="gold-btn">Record expense</button></form><div id="expenseOut"></div></div>
 </div>
 <div class="panel" style="margin-top:18px"><h3>Recent Expenses</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th></tr></thead><tbody>${(expenses.expenses||[]).map(x=>`<tr><td>${escapeHtml(x.occurred_at)}</td><td>${escapeHtml(x.category)}</td><td>${escapeHtml(x.description||"")}</td><td>${moneyMinor(x.amount_minor,x.currency)}</td></tr>`).join("")}</tbody></table></div></div>`);
}
async function createSubClub(e){
 e.preventDefault();
 try{
  const card=await api("/api/member/card");
  const d=await api("/api/pg/applications/sub",{method:"POST",body:JSON.stringify({parentOrganizationId:card.organization.id,proposedName:$("#subName").value,proposedSlug:$("#subSlug").value,contactEmail:$("#subEmail").value,contactPhone:$("#subPhone").value||undefined,countryCode:$("#subCountry").value.toUpperCase()})});
  $("#subAppOut").textContent="Application submitted for parent owner review. ID: "+d.applicationId;
  await renderOrgDashboard(document.getElementById("dashboard-root"));
 }catch(err){$("#subAppOut").textContent=err.message}
}
async function approveSubApplication(orgId,id){
 try{
  const d=await api("/api/pg/org/"+encodeURIComponent(orgId)+"/applications/"+encodeURIComponent(id)+"/approve",{method:"POST"});
  alert("Sub-Club approved. Give this one-time owner invitation securely to the approved owner: "+d.organization.ownerInviteCode);
  await renderOrgDashboard(document.getElementById("dashboard-root"));
 }catch(err){alert(err.message)}
}
async function createService(e){
 e.preventDefault();try{const orgId=(await api("/api/member/card")).organization.id;const d=await api("/api/org/"+orgId+"/services",{method:"POST",body:JSON.stringify({name:$("#serviceName").value,priceCoins:Number($("#servicePrice").value),description:$("#serviceDesc").value})});$("#serviceOut").innerHTML='<div class="status">Service created: '+escapeHtml(d.service.name)+'</div>';await renderOrgDashboard(document.getElementById("dashboard-root"))}catch(err){$("#serviceOut").textContent=err.message}
}
async function createExpense(e){
 e.preventDefault();try{const card=await api("/api/member/card");const amount=Math.round(Number($("#expenseAmount").value)*100);const d=await api("/api/org/"+card.organization.id+"/expenses",{method:"POST",body:JSON.stringify({amountMinor:amount,currency:"INR",category:$("#expenseCategory").value,description:$("#expenseDesc").value})});$("#expenseOut").innerHTML='<div class="status">Expense recorded: '+moneyMinor(d.expense.amount_minor)+'</div>';await renderOrgDashboard(document.getElementById("dashboard-root"))}catch(err){$("#expenseOut").textContent=err.message}
}
async function renderAdmin(root){const d=await api("/api/admin/overview");root.innerHTML=shell("Super Admin",`<div class="stats"><div class="stat">Members<b>${d.stats.members}</b></div><div class="stat">Branches<b>${d.stats.branches}</b></div><div class="stat">Inside<b>${d.stats.inside}</b></div><div class="stat">Coins<b>${d.stats.coins}</b></div></div><div class="panel-grid"><div class="panel"><h3>Generate Invite</h3><form class="form" data-submit="createInvite"><input id="invName" placeholder="Full name" required><input id="invDesig" placeholder="Designation / rank" required><input id="invContact" placeholder="Phone / email" required><button class="gold-btn">Generate single-use code</button></form><div id="inviteOut"></div></div><div class="panel"><h3>Register Branch</h3><form class="form" data-submit="createBranch"><input id="clubName" placeholder="Club name" required><input id="location" placeholder="Secret location" required><input id="mgrName" placeholder="Manager name" required><input id="mgrContact" placeholder="Manager contact" required><input id="mgrPass" type="password" minlength="8" placeholder="Manager password" required><button class="gold-btn">Register branch</button></form><div id="branchOut"></div></div></div><div class="panel" style="margin-top:18px"><h3>Live Entry / Exit Log</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Branch</th><th>Entry</th><th>Exit</th><th>Status</th></tr></thead><tbody>${d.access.map(x=>`<tr><td>${x.member_name}</td><td>${x.club_name}</td><td>${x.entry_at}</td><td>${x.exit_at||"—"}</td><td>${x.exit_at?"EXITED":"INSIDE CLUB"}</td></tr>`).join("")}</tbody></table></div></div>`)}
async function createInvite(e){e.preventDefault();try{const d=await api("/api/admin/invites",{method:"POST",body:JSON.stringify({fullName:$("#invName").value,designation:$("#invDesig").value,contact:$("#invContact").value})});$("#inviteOut").innerHTML=`<div class="status">Code: <b>${d.inviteCode}</b><br>Watermark: <b>${d.watermarkId}</b><br>Expires: ${d.expiresAt}</div>`}catch(err){$("#inviteOut").textContent=err.message}}
async function createBranch(e){e.preventDefault();try{const d=await api("/api/admin/branches",{method:"POST",body:JSON.stringify({clubName:$("#clubName").value,secretLocation:$("#location").value,managerName:$("#mgrName").value,managerContact:$("#mgrContact").value,password:$("#mgrPass").value})});$("#branchOut").innerHTML=`<div class="status">Branch ${d.branchId} created.<br>Manager login: ${d.managerLogin}</div>`}catch(err){$("#branchOut").textContent=err.message}}
async function renderMember(root){const c=await api("/api/member/card"),w=await api("/api/member/wallet"),assets=await api("/api/member/assets");root.innerHTML=shell("Member Dashboard",`<div class="panel-grid"><div class="panel"><h3>Personal Details</h3><div class="member-details"><p><span>Full name</span><strong>${escapeHtml(currentUser.fullName||c.memberName||"Not provided")}</strong></p><p><span>Email address</span><strong>${escapeHtml(currentUser.email||"Not provided")}</strong></p><p><span>Contact</span><strong>${escapeHtml(currentUser.phone||"Not provided")}</strong></p><p><span>Designation</span><strong>${escapeHtml(currentUser.designation||"Member")}</strong></p><p><span>Membership role</span><strong>MEMBER</strong></p><p><span>Member since</span><strong>${escapeHtml(currentUser.createdAt?new Date(currentUser.createdAt).toLocaleDateString():"—")}</strong></p></div></div><div class="panel"><h3>Membership Identity</h3><p class="eyebrow">SERIAL ID</p><strong>${escapeHtml(c.serialId||"PENDING")}</strong><p class="eyebrow" style="margin-top:18px">UNIQUE WATERMARK</p><strong>${escapeHtml(c.watermarkId||"PENDING")}</strong><p class="eyebrow" style="margin-top:18px">MEMBERSHIP STATUS</p><strong style="color:var(--gold-light)">ACTIVE</strong></div></div>${digitalCardMarkup(c)}<div class="panel-grid"><div class="panel"><h3>Wallet</h3><p class="eyebrow">AVAILABLE COINS</p><div style="font:600 42px Cinzel;color:var(--gold2)">${w.balance}</div><form class="form" data-submit="paymentIntent"><select id="payMethod"><option>UPI</option><option>CARD</option><option>NETBANKING</option><option>USDT</option></select><input id="payAmount" type="number" min="1" placeholder="Coin amount" required><button class="gold-btn">Create secure payment intent</button></form><div id="payOut"></div></div>
<div class="panel"><h3>Wallet Ledger</h3><div class="table-wrap"><table class="data-table"><tbody>${w.transactions.map(t=>`<tr><td>${t.type}</td><td>${t.amount>0?"+":""}${t.amount}</td><td>${t.balance_after}</td><td>${t.created_at}</td></tr>`).join("")}</tbody></table></div></div></div>
<div class="panel" style="margin-top:18px"><h3>Card Asset Customizer</h3><p class="muted">Upload a template, club logo or official stamp. Your unique watermark remains rendered above the card texture.</p><div class="panel-grid"><div class="form"><label>Card Template</label><input id="assetTemplate" type="file" accept="image/png,image/jpeg,image/webp"><label>Club Logo</label><input id="assetLogo" type="file" accept="image/png,image/jpeg,image/webp"><label>Official Stamp</label><input id="assetStamp" type="file" accept="image/png,image/jpeg,image/webp"><button class="gold-btn" data-action="saveAssets">Upload & apply</button><div id="assetOut"></div></div><div class="panel"><h3>Preview</h3><div id="assetPreview" class="asset-preview"></div></div></div></div>`);
if(assets.card_template_url)document.querySelector(".digital-card-front").style.backgroundImage=`linear-gradient(135deg,rgba(7,7,9,.76),rgba(20,14,7,.72)),url('${assets.card_template_url}')`;
}
async function uploadAsset(file){if(!file)return null;const fd=new FormData();fd.append("asset",file);const r=await fetch(apiUrl("/api/assets"),{method:"POST",headers:{Authorization:"Bearer "+token},body:fd});const d=await r.json();if(!r.ok)throw Error(d.error||"Asset upload failed");return d}
async function saveAssets(e){e.preventDefault();try{const t=await uploadAsset(document.getElementById("assetTemplate").files[0]),l=await uploadAsset(document.getElementById("assetLogo").files[0]),s=await uploadAsset(document.getElementById("assetStamp").files[0]);const d=await api("/api/member/assets",{method:"PUT",body:JSON.stringify({cardTemplateKey:t?.objectKey,clubLogoKey:l?.objectKey,officialStampKey:s?.objectKey})});document.getElementById("assetOut").innerHTML='<div class="status">Assets saved and watermark preserved.</div>';if(t)document.getElementById("member-card").style.backgroundImage=`linear-gradient(135deg,rgba(7,7,9,.76),rgba(20,14,7,.72)),url('${t.url}')`}catch(err){document.getElementById("assetOut").textContent=err.message}}
async function paymentIntent(e){e.preventDefault();try{const d=await api("/api/member/payment-intent",{method:"POST",body:JSON.stringify({amount:Number($("#payAmount").value),method:$("#payMethod").value,idempotencyKey:crypto.randomUUID()})});$("#payOut").innerHTML=`<div class="status">${d.status}<br>${d.message}<br>Reference: ${d.reference}</div>`}catch(err){$("#payOut").textContent=err.message}}
function renderBranch(root){root.innerHTML=shell("Branch Operations",`<div class="panel-grid"><div class="panel"><h3>Entry / Exit Scanner</h3><form class="form" data-submit="scanEntry"><input id="wm" placeholder="GHOST-WM-XXXX-XX" required><button class="gold-btn">Verify & enter · 100 coins</button></form><button class="ghost-btn" style="margin-top:10px" data-action="scanExit">Record exit</button><div id="scanOut"></div></div><div class="panel"><h3>Cashless POS</h3><form class="form" data-submit="pos"><input id="posWm" placeholder="Watermark ID" required><input id="posAmt" type="number" min="1" placeholder="Coins" required><input id="posNote" placeholder="Service note"><button class="gold-btn">Deduct coins</button></form><hr><form class="form" data-submit="cashTopup"><input id="cashWm" placeholder="Watermark ID" required><input id="cashAmt" type="number" min="1" placeholder="Coins" required><button class="ghost-btn">Verified cash → coins</button></form><div id="posOut"></div></div></div>`)}
async function scanEntry(e){e.preventDefault();try{const d=await api("/api/branch/entry",{method:"POST",body:JSON.stringify({watermarkId:$("#wm").value.trim()})});$("#scanOut").innerHTML=`<div class="status">Entry accepted for ${d.member.fullName}. Balance: ${d.member.coinBalance}. Access #${d.accessId}</div>`}catch(err){$("#scanOut").textContent=err.message}}
async function scanExit(){try{const d=await api("/api/branch/exit",{method:"POST",body:JSON.stringify({watermarkId:$("#wm").value.trim()})});$("#scanOut").innerHTML=`<div class="status">${d.message}</div>`}catch(err){$("#scanOut").textContent=err.message}}
async function pos(e){e.preventDefault();try{const d=await api("/api/branch/pos",{method:"POST",body:JSON.stringify({watermarkId:$("#posWm").value,amount:Number($("#posAmt").value),note:$("#posNote").value})});$("#posOut").innerHTML=`<div class="status">POS approved. New balance: ${d.balance}<br>Receipt: ${d.reference}</div>`}catch(err){$("#posOut").textContent=err.message}}
async function cashTopup(e){e.preventDefault();try{const d=await api("/api/branch/cash-topup",{method:"POST",body:JSON.stringify({watermarkId:$("#cashWm").value,amount:Number($("#cashAmt").value)})});$("#posOut").innerHTML=`<div class="status">Cash verified. New balance: ${d.balance}<br>Receipt: ${d.receipt}</div>`}catch(err){$("#posOut").textContent=err.message}}
consumeOAuthToken();
if(token){
 renderDashboard().catch(error=>{
  console.error("Session check failed:",error);
  if(error.status===401||error.status===403){
   $("#app").style.display="";
   localStorage.removeItem("ghost_token");localStorage.removeItem("ghost_role");token=null;role=null;currentUser=null;
   openAuth("member");
   const status=document.getElementById("status");if(status)status.textContent="Your session could not be verified. Please sign in again.";
  }else{
   let root=document.getElementById("dashboard-root");
   if(!root){root=document.createElement("div");root.id="dashboard-root";document.body.appendChild(root)}
   $("#app").style.display="none";root.style.display="block";
   root.innerHTML=shell("Portal unavailable",'<div class="panel"><h3>Could not load your dashboard</h3><p class="muted">'+escapeHtml(error.message||"Please retry in a moment.")+'</p><button class="gold-btn" data-action="retryDashboard">Retry</button></div>');
  }
 });
}

document.addEventListener("click", (event) => {
 const el=event.target.closest("[data-action]"); if(!el)return;
 switch(el.dataset.action){
  case "openAuth": openAuth("member"); break;
  case "adminPanel": openAdminPanel().catch(err=>alert(err.message)); break;
  case "approveApplication": approveApplication(el.dataset.id); break;\n  case "rejectApplication": rejectApplication(el.dataset.id); break;
  case "approveSubApplication": approveSubApplication(el.dataset.org,el.dataset.id); break;
  case "closeAdminPanel": closeAdminPanel(); break;
  case "retryDashboard": renderDashboard().catch(err=>alert(err.message)); break;
  case "googleLogin": { const invite=(document.getElementById("googleInvite")?.value||"").trim(); window.location.href=apiUrl("/api/auth/google/start"+(invite?"?inviteCode="+encodeURIComponent(invite):"")); break; }
  case "cardFlip": document.getElementById("member-card")?.classList.toggle("is-flipped"); break;
  case "cardCopy": { const value=el.dataset.copy||""; if(value){navigator.clipboard.writeText(value).then(()=>{el.textContent="Copied";setTimeout(()=>el.textContent="Copy member ID",1400)}).catch(()=>{el.textContent=value})} break; }
  case "closeModal": closeModal(); break;
  case "showRegister": showRegister(); break;
  case "logout": logout(); break;
  case "saveAssets": saveAssets(event); break;
  case "scanExit": scanExit(); break;
 }
});
document.addEventListener("submit", (event) => {
 const form=event.target.closest("form[data-submit]"); if(!form)return;
 event.preventDefault();
 switch(form.dataset.submit){
  case "branchLogin": branchLogin(event); break;
  case "login": login(event,form.dataset.role); break;
  case "registerMember": registerMember(event); break;
  case "createInvite": createInvite(event); break;
  case "createBranch": createBranch(event); break;
  case "paymentIntent": paymentIntent(event); break;
  case "scanEntry": scanEntry(event); break;
  case "pos": pos(event); break;
  case "cashTopup": cashTopup(event); break;
  case "createService": createService(event); break;\n  case "createExpense": createExpense(event); break;
  case "createSubClub": createSubClub(event); break;
 }
});
