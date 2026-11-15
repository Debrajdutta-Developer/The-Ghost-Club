let token=localStorage.getItem("ghost_token"),role=localStorage.getItem("ghost_role"),currentUser=null;
const $=s=>document.querySelector(s);
function openModal(html){$("#auth").innerHTML=html;$("#modal").classList.remove("hidden")}function closeModal(){$("#modal").classList.add("hidden")}
function openAuth(type){
  if(type==="branch") return openModal(branchLoginForm());
  openModal(loginForm(type,type==="admin"?"Secure Portal":"Member Access",type==="admin"?"Super Admin":"Black Card Member"));
}
function branchLoginForm(){return `<div class="form"><p class="eyebrow">THE GHOST CLUB</p><h2>Branch Access</h2><p>Authorized branch managers only.</p><form data-submit="branchLogin"><label>Club name</label><input id="branchClub" required><label>Manager contact</label><input id="branchContact" required><label>Password</label><input id="branchPass" type="password" minlength="8" required><button class="gold-btn">Authenticate branch</button></form><div id="status"></div></div>`}
async function branchLogin(e){e.preventDefault();$("#status").textContent="Authenticating…";try{const d=await api("/api/auth/branch-login",{method:"POST",body:JSON.stringify({clubName:$("#branchClub").value,managerContact:$("#branchContact").value,password:$("#branchPass").value})});setSession(d);closeModal();renderDashboard()}catch(err){$("#status").textContent=err.message}}
function loginForm(type,title,sub){return `<div class="auth-grid"><div class="form"><p class="eyebrow">THE GHOST CLUB</p><h2>${title}</h2><p>${sub}. Public signup is disabled.</p><form data-submit="login" data-role="${type}"><label>Email</label><input id="email" type="email" required><label>Password</label><input id="password" type="password" required><button class="gold-btn">Authenticate</button></form><div id="status"></div></div><div class="panel"><h3>Invitation only</h3><p class="muted">Members require an active single-use invitation. Never share credentials or invite codes.</p><button class="ghost-btn" data-action="showRegister">Redeem invite</button></div></div>`}
async function api(path,opts={}){opts.headers={...(opts.body&&typeof opts.body==="string"?{"Content-Type":"application/json"}:{}),...(opts.headers||{}),...(token?{Authorization:"Bearer "+token}:{})};const r=await fetch(path,opts);const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Request failed");return d}
async function login(e,type){e.preventDefault();$("#status").textContent="Authenticating…";try{const d=await api(type==="admin"?"/api/auth/admin-login":"/api/auth/member-login",{method:"POST",body:JSON.stringify({email:$("#email").value,password:$("#password").value})});setSession(d);closeModal();renderDashboard()}catch(err){$("#status").textContent=err.message}}
function setSession(d){token=d.token;role=d.user.role;currentUser=d.user;localStorage.setItem("ghost_token",token);localStorage.setItem("ghost_role",role)}
function showRegister(){openModal(`<div class="form"><p class="eyebrow">INVITE REDEMPTION</p><h2>Become a Member</h2><p>Only an active, single-use invitation can create a membership.</p><form data-submit="registerMember"><label>Invite code</label><input id="invite" required><label>Email</label><input id="regEmail" type="email" required><label>Phone</label><input id="phone" required><label>Password</label><input id="regPass" type="password" minlength="8" required><button class="gold-btn">Redeem invitation</button></form><div id="status"></div></div>`)}
async function registerMember(e){e.preventDefault();try{const d=await api("/api/auth/member-register",{method:"POST",body:JSON.stringify({inviteCode:$("#invite").value,email:$("#regEmail").value,phone:$("#phone").value,password:$("#regPass").value})});setSession(d);closeModal();renderDashboard()}catch(err){$("#status").textContent=err.message}}
async function renderDashboard(){if(!token)return;if(!currentUser)currentUser=(await api("/api/me")).user;$("#app").style.display="none";let root=document.getElementById("dashboard-root");if(!root){root=document.createElement("div");root.id="dashboard-root";document.body.appendChild(root)}if(role==="ADMIN")return renderAdmin(root);if(role==="BRANCH_MANAGER")return renderBranch(root);return renderMember(root)}
function shell(title,content){return `<div class="dashboard"><div class="dash-head"><div><p class="eyebrow">THE GHOST CLUB</p><h2 style="font-family:Cinzel;margin:4px 0">${title}</h2></div><button class="ghost-btn" data-action="logout">Exit</button></div>${content}</div>`}
function logout(){localStorage.clear();location.reload()}
async function renderAdmin(root){const d=await api("/api/admin/overview");root.innerHTML=shell("Super Admin",`<div class="stats"><div class="stat">Members<b>${d.stats.members}</b></div><div class="stat">Branches<b>${d.stats.branches}</b></div><div class="stat">Inside<b>${d.stats.inside}</b></div><div class="stat">Coins<b>${d.stats.coins}</b></div></div><div class="panel-grid"><div class="panel"><h3>Generate Invite</h3><form class="form" data-submit="createInvite"><input id="invName" placeholder="Full name" required><input id="invDesig" placeholder="Designation / rank" required><input id="invContact" placeholder="Phone / email" required><button class="gold-btn">Generate single-use code</button></form><div id="inviteOut"></div></div><div class="panel"><h3>Register Branch</h3><form class="form" data-submit="createBranch"><input id="clubName" placeholder="Club name" required><input id="location" placeholder="Secret location" required><input id="mgrName" placeholder="Manager name" required><input id="mgrContact" placeholder="Manager contact" required><input id="mgrPass" type="password" minlength="8" placeholder="Manager password" required><button class="gold-btn">Register branch</button></form><div id="branchOut"></div></div></div><div class="panel" style="margin-top:18px"><h3>Live Entry / Exit Log</h3><div class="table-wrap"><table class="data-table"><thead><tr><th>Member</th><th>Branch</th><th>Entry</th><th>Exit</th><th>Status</th></tr></thead><tbody>${d.access.map(x=>`<tr><td>${x.member_name}</td><td>${x.club_name}</td><td>${x.entry_at}</td><td>${x.exit_at||"—"}</td><td>${x.exit_at?"EXITED":"INSIDE CLUB"}</td></tr>`).join("")}</tbody></table></div></div>`)}
async function createInvite(e){e.preventDefault();try{const d=await api("/api/admin/invites",{method:"POST",body:JSON.stringify({fullName:$("#invName").value,designation:$("#invDesig").value,contact:$("#invContact").value})});$("#inviteOut").innerHTML=`<div class="status">Code: <b>${d.inviteCode}</b><br>Watermark: <b>${d.watermarkId}</b><br>Expires: ${d.expiresAt}</div>`}catch(err){$("#inviteOut").textContent=err.message}}
async function createBranch(e){e.preventDefault();try{const d=await api("/api/admin/branches",{method:"POST",body:JSON.stringify({clubName:$("#clubName").value,secretLocation:$("#location").value,managerName:$("#mgrName").value,managerContact:$("#mgrContact").value,password:$("#mgrPass").value})});$("#branchOut").innerHTML=`<div class="status">Branch ${d.branchId} created.<br>Manager login: ${d.managerLogin}</div>`}catch(err){$("#branchOut").textContent=err.message}}
async function renderMember(root){const c=await api("/api/member/card"),w=await api("/api/member/wallet"),assets=await api("/api/member/assets");root.innerHTML=shell("Black Card Member",digitalCardMarkup(c)+`<div class="panel-grid"><div class="panel"><h3>Wallet</h3><p class="eyebrow">AVAILABLE COINS</p><div style="font:600 42px Cinzel;color:var(--gold2)">${w.balance}</div><form class="form" data-submit="paymentIntent"><select id="payMethod"><option>UPI</option><option>CARD</option><option>NETBANKING</option><option>USDT</option></select><input id="payAmount" type="number" min="1" placeholder="Coin amount" required><button class="gold-btn">Create secure payment intent</button></form><div id="payOut"></div></div>
<div class="panel"><h3>Wallet Ledger</h3><div class="table-wrap"><table class="data-table"><tbody>${w.transactions.map(t=>`<tr><td>${t.type}</td><td>${t.amount>0?"+":""}${t.amount}</td><td>${t.balance_after}</td><td>${t.created_at}</td></tr>`).join("")}</tbody></table></div></div></div>
<div class="panel" style="margin-top:18px"><h3>Card Asset Customizer</h3><p class="muted">Upload a template, club logo or official stamp. Your unique watermark remains rendered above the card texture.</p><div class="panel-grid"><div class="form"><label>Card Template</label><input id="assetTemplate" type="file" accept="image/png,image/jpeg,image/webp"><label>Club Logo</label><input id="assetLogo" type="file" accept="image/png,image/jpeg,image/webp"><label>Official Stamp</label><input id="assetStamp" type="file" accept="image/png,image/jpeg,image/webp"><button class="gold-btn" data-action="saveAssets">Upload & apply</button><div id="assetOut"></div></div><div class="panel"><h3>Preview</h3><div id="assetPreview" class="asset-preview"></div></div></div></div>`);
await renderPaymentCardPanel(root);
if(assets.card_template_url)document.querySelector(".digital-card-front").style.backgroundImage=`linear-gradient(135deg,rgba(7,7,9,.76),rgba(20,14,7,.72)),url('${assets.card_template_url}')`;
}
async function renderPaymentCardPanel(root){
 let result;
 try{result=await api("/api/member/payment-card")}catch(error){
  root.insertAdjacentHTML("beforeend",`<section class="panel payment-card-panel"><p class="eyebrow">PAYMENT CARD</p><h3>Issuer-backed debit card</h3><p class="muted">${error.message}. Configure PostgreSQL and run the card migration to enable the sandbox module.</p><span class="card-env">NOT CONNECTED</span></section>`);
  return;
 }
 const card=result.card;
 if(!card){
  root.insertAdjacentHTML("beforeend",`<section class="panel payment-card-panel"><p class="eyebrow">THE GHOST CLUB · PAYMENT</p><h3>Ghost Club Debit Card</h3><p class="muted">Create a sandbox profile to preview the card controls. This does not issue a real bank card.</p><button class="gold-btn" data-action="issueSandboxCard">Create sandbox card</button><div id="paymentCardMessage" class="muted"></div></section>`);
  return;
 }
 const controls=card.controls||{};
 const control=(key,label)=>`<button class="card-control" data-action="toggleCardControl" data-control="${key}" data-enabled="${Boolean(controls[key])}"><span>${label}</span><b>${controls[key]?"ON":"OFF"}</b></button>`;
 root.insertAdjacentHTML("beforeend",`<section class="panel payment-card-panel">
  <div class="payment-card-heading"><div><p class="eyebrow">THE GHOST CLUB · DEBIT</p><h3>Payment Card</h3></div><span class="card-env">${card.environment}</span></div>
  <div class="payment-card-face"><div class="payment-card-brand">THE GHOST CLUB <span>DEBIT</span></div><div class="payment-card-chip"></div><div class="payment-card-number">•••• &nbsp; •••• &nbsp; •••• &nbsp; ${card.last4||"SANDBOX"}</div><div class="payment-card-foot"><span>${card.network||"SANDBOX NETWORK"}</span><b>${card.status}</b></div></div>
  <p class="muted">Sandbox preview only. No real card number is issued. It cannot pay merchants or withdraw cash from ATMs.</p>
  <h4>Card controls · demo only</h4><div class="card-control-grid">${control("online","Online payments")}${control("pos","POS payments")}${control("atm","ATM access")}${control("international","International use")}</div>
  <div id="paymentCardMessage" class="muted"></div>
 </section>`);
}
async function issueSandboxCard(){
 const target=document.getElementById("paymentCardMessage");
 try{await api("/api/member/payment-card/sandbox-issue",{method:"POST",body:"{}"});const root=document.getElementById("dashboard-root");root.querySelector(".payment-card-panel")?.remove();await renderPaymentCardPanel(root)}
 catch(error){if(target)target.textContent=error.message}
}
async function toggleCardControl(el){
 const key=el.dataset.control,enabled=el.dataset.enabled!=="true";
 try{await api("/api/member/payment-card/controls",{method:"PATCH",body:JSON.stringify({[key]:enabled})});const root=document.getElementById("dashboard-root");root.querySelector(".payment-card-panel")?.remove();await renderPaymentCardPanel(root)}
 catch(error){const target=document.getElementById("paymentCardMessage");if(target)target.textContent=error.message}
}
async function uploadAsset(file){if(!file)return null;const fd=new FormData();fd.append("asset",file);const r=await fetch("/api/assets",{method:"POST",headers:{Authorization:"Bearer "+token},body:fd});const d=await r.json();if(!r.ok)throw Error(d.error||"Asset upload failed");return d.url}
async function saveAssets(e){e.preventDefault();try{const t=await uploadAsset(document.getElementById("assetTemplate").files[0]),l=await uploadAsset(document.getElementById("assetLogo").files[0]),s=await uploadAsset(document.getElementById("assetStamp").files[0]);const d=await api("/api/member/assets",{method:"PUT",body:JSON.stringify({cardTemplateUrl:t||undefined,clubLogoUrl:l||undefined,officialStampUrl:s||undefined})});document.getElementById("assetOut").innerHTML='<div class="status">Assets saved and watermark preserved.</div>';if(t)document.getElementById("member-card").style.backgroundImage=`linear-gradient(135deg,rgba(7,7,9,.76),rgba(20,14,7,.72)),url('${t}')`}catch(err){document.getElementById("assetOut").textContent=err.message}}
async function paymentIntent(e){e.preventDefault();try{const d=await api("/api/member/payment-intent",{method:"POST",body:JSON.stringify({amount:Number($("#payAmount").value),method:$("#payMethod").value,idempotencyKey:crypto.randomUUID()})});$("#payOut").innerHTML=`<div class="status">${d.status}<br>${d.message}<br>Reference: ${d.reference}</div>`}catch(err){$("#payOut").textContent=err.message}}
function renderBranch(root){root.innerHTML=shell("Branch Operations",`<div class="panel-grid"><div class="panel"><h3>Entry / Exit Scanner</h3><form class="form" data-submit="scanEntry"><input id="wm" placeholder="GHOST-WM-XXXX-XX" required><button class="gold-btn">Verify & enter · 100 coins</button></form><button class="ghost-btn" style="margin-top:10px" data-action="scanExit">Record exit</button><div id="scanOut"></div></div><div class="panel"><h3>Cashless POS</h3><form class="form" data-submit="pos"><input id="posWm" placeholder="Watermark ID" required><input id="posAmt" type="number" min="1" placeholder="Coins" required><input id="posNote" placeholder="Service note"><button class="gold-btn">Deduct coins</button></form><hr><form class="form" data-submit="cashTopup"><input id="cashWm" placeholder="Watermark ID" required><input id="cashAmt" type="number" min="1" placeholder="Coins" required><button class="ghost-btn">Verified cash → coins</button></form><div id="posOut"></div></div></div>`)}
async function scanEntry(e){e.preventDefault();try{const d=await api("/api/branch/entry",{method:"POST",body:JSON.stringify({watermarkId:$("#wm").value.trim()})});$("#scanOut").innerHTML=`<div class="status">Entry accepted for ${d.member.fullName}. Balance: ${d.member.coinBalance}. Access #${d.accessId}</div>`}catch(err){$("#scanOut").textContent=err.message}}
async function scanExit(){try{const d=await api("/api/branch/exit",{method:"POST",body:JSON.stringify({watermarkId:$("#wm").value.trim()})});$("#scanOut").innerHTML=`<div class="status">${d.message}</div>`}catch(err){$("#scanOut").textContent=err.message}}
async function pos(e){e.preventDefault();try{const d=await api("/api/branch/pos",{method:"POST",body:JSON.stringify({watermarkId:$("#posWm").value,amount:Number($("#posAmt").value),note:$("#posNote").value})});$("#posOut").innerHTML=`<div class="status">POS approved. New balance: ${d.balance}<br>Receipt: ${d.reference}</div>`}catch(err){$("#posOut").textContent=err.message}}
async function cashTopup(e){e.preventDefault();try{const d=await api("/api/branch/cash-topup",{method:"POST",body:JSON.stringify({watermarkId:$("#cashWm").value,amount:Number($("#cashAmt").value)})});$("#posOut").innerHTML=`<div class="status">Cash verified. New balance: ${d.balance}<br>Receipt: ${d.receipt}</div>`}catch(err){$("#posOut").textContent=err.message}}
if(token){renderDashboard().catch(()=>logout())}

document.addEventListener("click", (event) => {
 const el=event.target.closest("[data-action]"); if(!el)return;
 switch(el.dataset.action){
  case "openAuth": openAuth(el.dataset.role); break;
  case "cardFlip": document.getElementById("member-card")?.classList.toggle("is-flipped"); break;
  case "cardCopy": { const value=el.dataset.copy||""; if(value){navigator.clipboard.writeText(value).then(()=>{el.textContent="Copied";setTimeout(()=>el.textContent="Copy member ID",1400)}).catch(()=>{el.textContent=value})} break; }
  case "closeModal": closeModal(); break;
  case "showRegister": showRegister(); break;
  case "logout": logout(); break;
  case "saveAssets": saveAssets(event); break;
  case "issueSandboxCard": issueSandboxCard(); break;
  case "toggleCardControl": toggleCardControl(el); break;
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
 }
});
