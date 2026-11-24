window.digitalCardMarkup = function(c) {
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const names = ["Slate","Silver","Titanium","Gold","Platinum","Sapphire","Emerald","Diamond","Obsidian","Sovereign"];
  const palettes = ["slate","silver","titanium","gold","platinum","sapphire","emerald","diamond","obsidian","sovereign"];
  const level = Math.min(10,Math.max(1,Number(c.cardLevel||1)));
  const name=esc(c.memberName||"PRIVATE MEMBER");
  const designation=esc(c.designation||"PRIVATE MEMBER");
  const serial=esc(c.serialId||"PENDING");
  const watermark=esc(c.watermarkId||"PENDING");
  const tier=names[level-1], palette=palettes[level-1];
  const status=String(c.cardStatus||"ACTIVE").toUpperCase();
  const crest='<svg class="card-crest" viewBox="0 0 70 82" role="img" aria-label="The Ghost Club crest"><path d="M35 4 59 16v22c0 17-10 30-24 39C21 68 11 55 11 38V16L35 4Z" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="m35 17 5 14 15 1-12 9 4 15-12-9-12 9 4-15-12-9 15-1 5-14Z" fill="none" stroke="currentColor" stroke-width="1.05"/><path d="M35 25v30M23 40h24" stroke="currentColor" stroke-width=".7" opacity=".65"/></svg>';
  return '<section class="digital-card-section"><div class="digital-card-heading"><div><p class="eyebrow">THE GHOST CLUB · PRIVATE MEMBERSHIP</p><h2>'+name+'</h2><p>'+designation+' · Level '+level+' '+tier+'</p></div><span class="card-live-status '+(status==="ACTIVE"?'':'is-inactive')+'"><i></i>'+esc(status)+' MEMBERSHIP</span></div>'+
  '<div class="digital-card-scene"><div class="digital-card tier-'+palette+'" id="member-card" tabindex="0" role="button" aria-label="Flip membership card" data-action="cardFlip">'+
  '<div class="digital-card-face digital-card-front"><div class="digital-card-material"></div><div class="digital-card-inset"></div>'+
  '<div class="digital-card-top"><div class="digital-card-brand"><span class="brand-wordmark">THE GHOST CLUB<small>PRIVATE MEMBERSHIP</small></span></div><span class="digital-card-edition"><small>MEMBERSHIP TIER</small><strong>'+String(level).padStart(2,'0')+' / 10</strong><em>'+tier.toUpperCase()+'</em></span></div>'+
  '<div class="digital-card-emblem">'+crest+'</div>'+
  '<div class="digital-card-center"><span class="digital-card-label">CARDHOLDER</span><strong>'+name+'</strong><span class="digital-card-tier">'+designation+'</span></div>'+
  '<div class="digital-card-bottom"><div><small>MEMBER REFERENCE</small><strong>'+serial+'</strong></div><span class="digital-card-edition-mark">THE GHOST CLUB <i>·</i> EST. PRIVATE</span></div></div>'+
  '<div class="digital-card-face digital-card-back"><div class="digital-card-inset"></div><div class="digital-card-back-head"><span>THE GHOST CLUB</span><span>MEMBERSHIP CREDENTIAL</span></div><div class="digital-card-back-band"></div><div class="digital-card-back-info"><div><small>MEMBER REFERENCE</small><strong>'+serial+'</strong></div><div><small>IDENTITY WATERMARK</small><strong>'+watermark+'</strong></div><div><small>MEMBERSHIP TIER</small><strong>LEVEL '+String(level).padStart(2,'0')+' · '+tier.toUpperCase()+'</strong></div><div><small>MEMBERSHIP STATUS</small><strong>'+esc(status)+'</strong></div></div><div class="digital-card-back-foot"><span>PRIVATE BY DESIGN</span><span>ISSUED BY THE GHOST CLUB</span></div></div></div></div>'+
  '<div class="digital-card-controls"><button class="gold-btn" type="button" data-action="cardCopy" data-copy="'+serial+'">Copy member ID</button><button class="ghost-btn" type="button" data-action="cardFlip">View reverse</button><span class="digital-card-hint">Official digital membership identity</span></div></section>';
};