const API_BASE=(window.GHOST_API_BASE||"").replace(/\/$/,"");
let token=localStorage.getItem("ghost_token"),role=localStorage.getItem("ghost_role"),currentUser=null;
let adminState={members:[],branches:[],payments:[],audit:[],access:[]};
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
 if(role==="ADMIN")await renderAdmin(root);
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
 try{await renderAdmin(root)}catch(error){root.innerHTML=shell("Admin Panel",'<div class="panel"><h3>Could not load admin data</h3><p class="muted">'+escapeHtml(error.message||"Request failed")+'</p><button class="ghost-btn" data-action="closeAdminPanel">Back to website</button></div>')}
}
function closeAdminPanel(){const root=document.getElementById("dashboard-root");if(root)root.style.display="none";$("#app").style.display=""}
function shell(title,content){return `<div class="dashboard"><div class="dash-head"><div><p class="eyebrow">THE GHOST CLUB · PRIVATE PORTAL</p><h2 style="font-family:Cinzel;margin:4px 0">${escapeHtml(title)}</h2></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="ghost-btn" data-action="closeAdminPanel">Back to website</button><button class="ghost-btn" data-action="logout">Sign out</button></div></div>${content}</div>`}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>ch==="&"?"&amp;":ch==="<"?"&lt;":ch===">"?"&gt;":ch.charCodeAt(0)===34?"&quot;":"&#39;")}
function logout(){localStorage.removeItem("ghost_token");localStorage.removeItem("ghost_role");token=null;role=null;currentUser=null;location.reload()}
function adminNum(n){return Number(n||0).toLocaleString("en-IN")}
function adminDate(v){if(!v)return "—";const d=new Date(v.replace(" ","T")+"Z");return Number.isNaN(d.getTime())?v:d.toLocaleString("en-IN",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})}
function adminChart(daily){
 const max=Math.max(1,...daily.map(x=>Math.max(Number(x.credits||0),Number(x.debits||0))));
 return daily.map(x=>`<div class="chart-col" title="${escapeHtml(x.day)} · +${adminNum(x.credits)} / -${adminNum(x.debits)}"><div class="chart-bars"><i style="height:${Math.max(3,Number(x.credits||0)/max*100)}%"></i><b style="height:${Math.max(3,Number(x.debits||0)/max*100)}%"></b></div><span>${escapeHtml(String(x.day).slice(5))}</span></div>`).join("");
}
function adminTableRows(items,kind){
 if(!items.length)return '<tr><td colspan="8" class="empty-state">No records found.</td></tr>';
 if(kind==="members")return items.map(x=>`<tr data-member-row="${escapeHtml(x.id)}" tabindex="0" title="Open member details"><td><strong>${escapeHtml(x.full_name)}</strong><small>${escapeHtml(x.designation||"Member")}</small></td><td>${escapeHtml(x.serial_id||"—")}</td><td>${escapeHtml(x.watermark_id||"—")}</td><td>${adminNum(x.coin_balance)}</td><td>${adminNum(x.visits)}</td><td>${adminDate(x.created_at)}</td></tr>`).join("");
 if(kind==="branches")return items.map(x=>`<tr><td><strong>${escapeHtml(x.club_name)}</strong><small>${escapeHtml(x.manager_name||"—")}</small></td><td><span class="status-pill ${x.active?"confirmed":"failed"}">${x.active?"ACTIVE":"SUSPENDED"}</span></td><td>${adminNum(x.todayEntries)}</td><td>${adminNum(x.inside)}</td><td>${adminNum(x.managers)}</td><td><button class="ghost-btn" data-action="branchStatus" data-branch-id="${escapeHtml(x.id)}" data-active="${x.active?"true":"false"}">${x.active?"Suspend":"Reactivate"}</button></td></tr>`).join("");
 if(kind==="payments")return items.map(x=>`<tr><td>${escapeHtml(x.reference)}</td><td>${escapeHtml(x.full_name)}</td><td>${escapeHtml(x.method)}</td><td>${adminNum(x.amount)}</td><td><span class="status-pill ${String(x.status).toLowerCase()}">${escapeHtml(x.status)}</span></td><td>${adminDate(x.created_at)}</td></tr>`).join("");
 if(kind==="audit")return items.map(x=>`<tr><td>${adminDate(x.created_at)}</td><td><strong>${escapeHtml(x.action)}</strong></td><td>${escapeHtml(x.entity_type)} #${escapeHtml(x.entity_id||"—")}</td><td>${escapeHtml(x.actor)}</td></tr>`).join("");
 return items.map(x=>`<tr><td>${escapeHtml(x.member_name)}</td><td>${escapeHtml(x.club_name)}</td><td>${adminDate(x.entry_at)}</td><td>${adminDate(x.exit_at)}</td><td><span class="status-pill ${x.status==="INSIDE"?"inside":"exited"}">${x.status}</span></td></tr>`).join("");
}
async function renderAdmin(root){
 const d=await api("/api/admin/dashboard");
 adminState={members:d.members||[],branches:d.branches||[],payments:d.payments||[],audit:d.audit||[],access:d.access||[]};
 root.innerHTML=shell("Super Admin",`
 <div class="admin-toolbar"><div><p class="muted">Command Center · live operational overview</p></div><div class="admin-toolbar-actions"><button class="ghost-btn" data-action="refreshAdmin">↻ Refresh</button><button class="ghost-btn" data-action="exportAdmin">⇩ Export CSV</button><button class="gold-btn" data-action="adminQuickInvite">+ Invite member</button></div></div>
 <div class="stats admin-stats">
  <div class="stat"><span>Members</span><b>${adminNum(d.stats.members)}</b><small>${adminNum(d.stats.pendingInvites)} pending invites</small></div>
  <div class="stat"><span>Active Clubs</span><b>${adminNum(d.stats.branches)}</b><small>Live branch network</small></div>
  <div class="stat"><span>Inside Now</span><b>${adminNum(d.stats.inside)}</b><small>Currently checked in</small></div>
  <div class="stat"><span>Coin Supply</span><b>${adminNum(d.stats.coins)}</b><small>Member wallet balances</small></div>
  <div class="stat"><span>Payment Volume</span><b>${adminNum(d.stats.paymentVolume)}</b><small>${adminNum(d.stats.paymentPending)} pending</small></div>
 </div>
 <div class="admin-layout">
  <section class="panel admin-main">
   <div class="section-title-row"><div><p class="eyebrow">TREASURY ACTIVITY</p><h3>14-day wallet flow</h3></div><div class="chart-legend"><span><i></i>Credits</span><span><b></b>Debits</span></div></div>
   <div class="admin-chart">${adminChart(d.daily)}</div>
  </section>
  <aside class="panel admin-side"><p class="eyebrow">SYSTEM PULSE</p><div class="pulse-row"><span>Member activity</span><strong>${adminNum(d.stats.members)}</strong></div><div class="pulse-row"><span>Open visits</span><strong>${adminNum(d.stats.inside)}</strong></div><div class="pulse-row"><span>Pending payments</span><strong>${adminNum(d.stats.paymentPending)}</strong></div><div class="pulse-row"><span>Pending invites</span><strong>${adminNum(d.stats.pendingInvites)}</strong></div><div class="admin-status"><span class="live-dot"></span> Operational</div><div class="admin-alerts"><div><span>Attention</span><strong>${adminNum(d.stats.pendingInvites)} invites awaiting redemption</strong></div><div><span>Payments</span><strong>${adminNum(d.stats.paymentPending)} payment intents pending</strong></div></div></aside>
 </div>
 <div class="admin-tabs" role="tablist">
  <button class="admin-tab active" data-admin-tab="overview">Overview</button><button class="admin-tab" data-admin-tab="members">Members</button><button class="admin-tab" data-admin-tab="branches">Clubs</button><button class="admin-tab" data-admin-tab="payments">Payments</button><button class="admin-tab" data-admin-tab="audit">Audit</button>
 </div>
 <div id="admin-tab-overview" class="admin-tab-panel active">
  <div class="panel-grid">
   <div class="panel"><div class="section-title-row"><div><p class="eyebrow">LIVE ACCESS</p><h3>Recent entry / exit</h3></div><button class="ghost-btn" data-admin-tab-jump="overview">View all</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Club</th><th>Entry</th><th>Exit</th><th>Status</th></tr></thead><tbody>${adminTableRows(d.access.slice(0,10),"access")}</tbody></table></div></div>
   <div class="panel"><p class="eyebrow">CLUB PERFORMANCE</p><h3>Today's activity</h3><div class="branch-list">${d.branches.slice(0,6).map(x=>`<div class="branch-row"><div><strong>${escapeHtml(x.club_name)}</strong><small>${escapeHtml(x.manager_name||"Manager")}</small></div><div><b>${adminNum(x.todayEntries)}</b><small>entries</small></div><div><b>${adminNum(x.inside)}</b><small>inside</small></div></div>`).join("")||'<p class="muted">No clubs yet.</p>'}</div></div>
  </div>
 </div>
 <div id="admin-tab-members" class="admin-tab-panel"><div class="panel"><div class="section-title-row"><div><p class="eyebrow">MEMBER DIRECTORY</p><h3>Members</h3><p class="muted admin-hint">Tap a member row to inspect their profile.</p></div><input class="admin-search" id="adminMemberSearch" placeholder="Search name, serial or watermark"></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Serial</th><th>Watermark</th><th>Coins</th><th>Visits</th><th>Joined</th></tr></thead><tbody id="adminMembersBody">${adminTableRows(d.members,"members")}</tbody></table></div></div></div>
 <div id="admin-tab-branches" class="admin-tab-panel"><div class="panel"><div class="section-title-row"><div><p class="eyebrow">CLUB NETWORK</p><h3>Clubs & operations</h3></div><button class="gold-btn" data-admin-tab="create">+ Register club</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Club</th><th>Status</th><th>Today</th><th>Inside</th><th>Managers</th><th>Control</th></tr></thead><tbody>${adminTableRows(d.branches,"branches")}</tbody></table></div></div></div>
 <div id="admin-tab-payments" class="admin-tab-panel"><div class="panel"><div class="section-title-row"><div><p class="eyebrow">PAYMENT MONITOR</p><h3>Payment intents</h3></div><span class="status-pill pending">${adminNum(d.stats.paymentPending)} pending</span></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Reference</th><th>Member</th><th>Method</th><th>Amount</th><th>Status</th><th>Created</th></tr></thead><tbody>${adminTableRows(d.payments,"payments")}</tbody></table></div></div></div>
 <div id="admin-tab-audit" class="admin-tab-panel"><div class="panel"><p class="eyebrow">SECURITY TRAIL</p><h3>Recent audit events</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Time</th><th>Action</th><th>Entity</th><th>Actor</th></tr></thead><tbody>${adminTableRows(d.audit,"audit")}</tbody></table></div></div></div>
 <div class="panel-grid admin-actions-grid">
  <div class="panel"><p class="eyebrow">MEMBERSHIP</p><h3>Generate invite</h3><form class="form" data-submit="createInvite"><input id="invName" placeholder="Full name" required><input id="invDesig" placeholder="Designation / rank" required><input id="invContact" placeholder="Phone / email" required><button class="gold-btn">Generate single-use code</button></form><div id="inviteOut"></div></div>
  <div class="panel"><p class="eyebrow">CLUB NETWORK</p><h3>Register club</h3><form class="form" data-submit="createBranch"><input id="clubName" placeholder="Club name" required><input id="location" placeholder="Secret location" required><input id="mgrName" placeholder="Manager name" required><input id="mgrContact" placeholder="Manager contact" required><input id="mgrPass" type="password" minlength="8" placeholder="Manager password" required><button class="gold-btn">Register branch</button></form><div id="branchOut"></div></div>
 </div>
 <div id="admin-member-drawer" class="admin-drawer" aria-hidden="true"></div>`);
}
function switchAdminTab(name){
 document.querySelectorAll(".admin-tab").forEach(b=>b.classList.toggle("active",b.dataset.adminTab===name));
 document.querySelectorAll(".admin-tab-panel").forEach(p=>p.classList.toggle("active",p.id==="admin-tab-"+name));
}
function openAdminMember(memberId){
 const m=adminState.members.find(x=>String(x.id)===String(memberId)); if(!m)return;
 const drawer=document.getElementById("admin-member-drawer"); if(!drawer)return;
 drawer.innerHTML=`<div class="admin-drawer-backdrop" data-action="closeMemberDrawer"></div><aside class="admin-drawer-panel"><button class="close" data-action="closeMemberDrawer">×</button><p class="eyebrow">MEMBER PROFILE</p><h3>${escapeHtml(m.full_name)}</h3><p class="muted">${escapeHtml(m.designation||"Member")}</p><div class="member-profile-grid"><div><span>Serial ID</span><strong>${escapeHtml(m.serial_id||"—")}</strong></div><div><span>Watermark</span><strong>${escapeHtml(m.watermark_id||"—")}</strong></div><div><span>Coin balance</span><strong>${adminNum(m.coin_balance)}</strong></div><div><span>Total visits</span><strong>${adminNum(m.visits)}</strong></div><div><span>Joined</span><strong>${adminDate(m.created_at)}</strong></div></div><div class="admin-drawer-actions"><button class="ghost-btn" data-action="copyMemberId" data-copy="${escapeHtml(m.serial_id||"")}">Copy member ID</button><button class="ghost-btn" data-action="memberStatus" data-member-id="${escapeHtml(m.id)}" data-status="${escapeHtml(m.status||"ACTIVE")}">${m.status==="SUSPENDED"?"Reactivate member":"Suspend member"}</button><button class="gold-btn" data-action="coinAdjust" data-member-id="${escapeHtml(m.id)}">Adjust coins</button></div></aside>`;
 drawer.classList.add("open"); drawer.setAttribute("aria-hidden","false");
}
async function branchStatus(id,active){
 const next=!active;
 const reason=window.prompt(next?"Reason for reactivation:":"Reason for club suspension:");
 if(!reason||reason.trim().length<3)return;
 await api("/api/admin/branches/"+encodeURIComponent(id)+"/status",{method:"POST",body:JSON.stringify({active:next,reason:reason.trim()})});
 const r=document.getElementById("dashboard-root");if(r)await renderAdmin(r);
}
async function memberStatus(id,status){
 const next=status==="SUSPENDED"?"ACTIVE":"SUSPENDED";
 const reason=window.prompt(next==="SUSPENDED"?"Reason for suspension:":"Reason for reactivation:");
 if(!reason||reason.trim().length<3)return;
 await api("/api/admin/members/"+encodeURIComponent(id)+"/status",{method:"POST",body:JSON.stringify({status:next,reason:reason.trim()})});
 const r=document.getElementById("dashboard-root");if(r)await renderAdmin(r);
}
async function coinAdjust(id){
 const raw=window.prompt("Coin adjustment. Use a negative number to deduct:");
 if(raw===null)return;
 const amount=Number(raw);if(!Number.isInteger(amount)||amount===0)return alert("Enter a non-zero whole number.");
 const reason=window.prompt("Reason for this adjustment:");
 if(!reason||reason.trim().length<3)return;
 const d=await api("/api/admin/members/"+encodeURIComponent(id)+"/coin-adjustment",{method:"POST",body:JSON.stringify({amount,reason:reason.trim()})});
 alert("Adjustment recorded. New balance: "+d.balance);
 const r=document.getElementById("dashboard-root");if(r)await renderAdmin(r);
}
function closeMemberDrawer(){const d=document.getElementById("admin-member-drawer");if(d){d.classList.remove("open");d.setAttribute("aria-hidden","true")}}
function exportAdminCsv(){
 const rows=adminState.members||[], header=["Full Name","Designation","Serial ID","Watermark ID","Coins","Visits","Joined"];
 const csv=[header,...rows.map(x=>[x.full_name,x.designation,x.serial_id,x.watermark_id,x.coin_balance,x.visits,x.created_at])].map(r=>r.map(v=>`"${String(v??"").replace(/"/g,'""')}"`).join(",")).join("\n");
 const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a"); a.href=url;a.download="the-ghost-club-members.csv";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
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
  case "refreshAdmin": { const r=document.getElementById("dashboard-root"); if(r) renderAdmin(r).catch(err=>alert(err.message)); break; }
  case "exportAdmin": exportAdminCsv(); break;
  case "closeMemberDrawer": closeMemberDrawer(); break;
  case "copyMemberId": { const value=el.dataset.copy||""; if(value) navigator.clipboard?.writeText(value); break; }
  case "memberStatus": memberStatus(el.dataset.memberId,el.dataset.status).catch(err=>alert(err.message)); break;
  case "coinAdjust": coinAdjust(el.dataset.memberId).catch(err=>alert(err.message)); break;\n  case "branchStatus": branchStatus(el.dataset.branchId,el.dataset.active==="true").catch(err=>alert(err.message)); break;
  case "adminQuickInvite": document.getElementById("invName")?.focus(); document.getElementById("admin-tab-overview")?.scrollIntoView({behavior:"smooth",block:"start"}); break;
 }
});
document.addEventListener("click", (event) => {
 const row=event.target.closest("[data-member-row]"); if(row){openAdminMember(row.dataset.memberRow);return}
 const tab=event.target.closest("[data-admin-tab]");
 if(tab){switchAdminTab(tab.dataset.adminTab);return}
});
document.addEventListener("input",(event)=>{
 if(event.target.id!=="adminMemberSearch")return;
 const q=event.target.value.toLowerCase().trim();
 document.querySelectorAll("#adminMembersBody tr").forEach(row=>row.style.display=row.textContent.toLowerCase().includes(q)?"":"none");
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
 }
});
