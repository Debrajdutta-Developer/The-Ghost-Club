window.digitalCardMarkup = function(c) {
 const esc=v=>String(v==null?"":v).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
 const tiers=["Slate","Silver","Titanium","Gold","Platinum","Sapphire","Emerald","Diamond","Obsidian","Sovereign"];
 const themes=[
  ["#788087","#171b20","#dce0e2","#aeb6bc","#343a40"],
  ["#e4e5e3","#777c80","#fffefa","#c8cbca","#4b5053"],
  ["#858d94","#252b31","#e3e7e9","#b7c0c6","#424b53"],
  ["#bd9654","#493315","#ffe0a0","#d6b56e","#795522"],
  ["#d9d9d5","#85898d","#fffef6","#e3e3df","#55595d"],
  ["#2786c5","#082b50","#b5e2ff","#4da3e6","#0b477c"],
  ["#23936c","#063d2d","#b8f4d5","#4bc495","#0b6147"],
  ["#eef5f5","#89999f","#ffffff","#e6f1f2","#53666e"],
  ["#4a454f","#09090c","#e5d9ee","#9b8aa7","#211e26"],
  ["#b18a4c","#21170a","#ffe5a7","#e4c27c","#6d4c1f"]
 ];
 const level=Math.min(10,Math.max(1,Number(c.cardLevel||1))),tier=tiers[level-1],p=themes[level-1];
 const member=esc(c.memberName||"PRIVATE MEMBER"),serial=esc(c.serialId||"GC-00000"),status=esc(String(c.cardStatus||"ACTIVE").toUpperCase());
 const id="gc"+Math.random().toString(36).slice(2,8);
 const crest=(x,y,s)=>'<g transform="translate('+x+' '+y+') scale('+s+')" stroke="url(#crestMetal)" stroke-linejoin="round"><path d="M100 5C65 28 35 58 31 101c-4 44 18 76 69 112 51-36 73-68 69-112-4-43-34-73-69-96Z" fill="#08090b" fill-opacity=".88" stroke-width="3"/><path d="M100 17C73 37 54 65 54 103c0 34 17 62 46 87 29-25 46-53 46-87 0-38-19-66-46-86Z" fill="#111316" stroke-width="1.4"/><path d="M61 94 91 83 79 103M139 94 109 83 121 103" fill="none" stroke="#f3ead8" stroke-width="4" stroke-linecap="round"/><path d="M87 126q13 9 26 0" fill="none" stroke="#d5c8b1" stroke-width="2" opacity=".65"/><path d="M100 7 100 0M31 102 9 102M169 102 191 102" fill="none" stroke="#e6d5b5" stroke-width="1" opacity=".7"/></g>';
 const chip='<g transform="translate(68 164)"><rect width="68" height="54" rx="8" fill="url(#chipGold)" stroke="#f5e4bc" stroke-width="1.5"/><path d="M23 0v54M45 0v54M0 18h23m22 0h23M0 36h23m22 0h23M23 18h22v18H23z" fill="none" stroke="#6b583a" stroke-width="1.4"/><path d="M8 8h52M8 46h52" stroke="#fff4d8" opacity=".45"/></g>';
 const front='<svg class="gc-vector" viewBox="0 0 860 540" role="img" aria-label="'+tier+' Ghost Club membership card front"><defs>'+
 '<linearGradient id="'+id+'metal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="'+p[2]+'"/><stop offset=".18" stop-color="'+p[0]+'"/><stop offset=".52" stop-color="'+p[1]+'"/><stop offset=".82" stop-color="'+p[4]+'"/><stop offset="1" stop-color="'+p[3]+'"/></linearGradient>'+
 '<linearGradient id="'+id+'edge" x1="0" y1="0" x2="0.9" y2="1"><stop stop-color="'+p[2]+'"/><stop offset=".45" stop-color="'+p[3]+'"/><stop offset="1" stop-color="'+p[1]+'"/></linearGradient>'+
 '<linearGradient id="crestMetal" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff7df"/><stop offset=".48" stop-color="'+p[2]+'"/><stop offset="1" stop-color="'+p[3]+'"/></linearGradient>'+
 '<linearGradient id="chipGold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff0c2"/><stop offset=".5" stop-color="#b49359"/><stop offset="1" stop-color="#f8e3ad"/></linearGradient>'+
 '<pattern id="'+id+'brush" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 .5H5" stroke="#fff" stroke-opacity=".16" stroke-width=".7"/><path d="M0 3H5" stroke="#000" stroke-opacity=".13" stroke-width=".5"/></pattern>'+
 '<pattern id="'+id+'etch" width="44" height="44" patternUnits="userSpaceOnUse"><path d="M0 44 44 0M-11 11 11-11M33 55 55 33" stroke="'+p[2]+'" stroke-opacity=".22" stroke-width="1"/><path d="M0 0 44 44" stroke="#fff" stroke-opacity=".08" stroke-width="1"/></pattern>'+
 '<filter id="'+id+'shadow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter></defs>'+
 '<rect x="8" y="8" width="844" height="524" rx="30" fill="#000" opacity=".55" filter="url(#'+id+'shadow)"/>'+
 '<rect x="5" y="5" width="850" height="530" rx="28" fill="url(#'+id+'edge)"/><rect x="12" y="12" width="836" height="516" rx="23" fill="url(#'+id+'metal)" stroke="#fff" stroke-opacity=".55" stroke-width="1.5"/>'+
 '<rect x="15" y="15" width="830" height="510" rx="20" fill="url(#'+id+'brush)"/><rect x="15" y="15" width="830" height="510" rx="20" fill="url(#'+id+'etch)"/>'+
 '<path d="M470 15H845V525H260Z" fill="#fff" opacity=".035"/><path d="M530 15H845L330 525H15Z" fill="#000" opacity=".11"/>'+
 '<path d="M580 15H845V280L335 525H15Z" fill="none" stroke="'+p[2]+'" stroke-opacity=".62" stroke-width="3"/><path d="M635 15H845V220L420 525H300Z" fill="none" stroke="#fff" stroke-opacity=".36" stroke-width="2"/><path d="M688 15H845V165L485 525H420Z" fill="none" stroke="'+p[2]+'" stroke-opacity=".38" stroke-width="1.5"/>'+
 '<rect x="25" y="25" width="810" height="490" rx="15" fill="none" stroke="#fff" stroke-opacity=".26" stroke-width="1"/>'+
 '<text x="62" y="82" fill="#fff2d9" font-family="Georgia,serif" font-size="25" letter-spacing="4">THE GHOST CLUB</text><text x="64" y="105" fill="#f4e5c6" fill-opacity=".72" font-family="Arial,sans-serif" font-size="10" letter-spacing="4">PRIVATE MEMBERSHIP</text>'+
 chip+crest(605,145,1.05)+
 '<text x="62" y="363" fill="#fff6e5" font-family="Georgia,serif" font-size="54" letter-spacing="5">'+tier.toUpperCase()+'</text><text x="65" y="397" fill="#f7e9ce" font-family="Arial,sans-serif" font-size="15" letter-spacing="4">PRIVATE MEMBERSHIP</text>'+
 '<path d="M62 449H798" stroke="#fff" stroke-opacity=".3"/><text x="64" y="482" fill="#fff1d4" font-family="Arial,sans-serif" font-size="15" letter-spacing="2">MEMBER:  '+serial+'</text><text x="795" y="482" text-anchor="end" fill="#fff1d4" font-family="Arial,sans-serif" font-size="13" letter-spacing="3">'+String(level).padStart(2,"0")+' / 10</text>'+
 '<path d="M40 40 80 40M40 40 40 80M820 40 780 40M820 40 820 80M40 500 80 500M40 500 40 460M820 500 780 500M820 500 820 460" stroke="#fff" stroke-opacity=".35" stroke-width="1.5" fill="none"/></svg>';
 const back='<svg class="gc-vector" viewBox="0 0 860 540" role="img" aria-label="Ghost Club membership card reverse"><defs><linearGradient id="'+id+'back" x1="0" y1="0" x2="1" y2="1"><stop stop-color="'+p[0]+'"/><stop offset=".52" stop-color="'+p[1]+'"/><stop offset="1" stop-color="'+p[4]+'"/></linearGradient><linearGradient id="'+id+'plate" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#f2e5cb"/><stop offset=".5" stop-color="#8e806c"/><stop offset="1" stop-color="#e8dcc5"/></linearGradient></defs>'+
 '<rect x="5" y="5" width="850" height="530" rx="28" fill="url(#'+id+'edge)"/><rect x="12" y="12" width="836" height="516" rx="23" fill="url(#'+id+'back)" stroke="#fff" stroke-opacity=".55"/>'+
 '<rect x="15" y="15" width="830" height="115" rx="18" fill="#080808"/><path d="M15 112H845V150H15Z" fill="#292929"/><path d="M15 148H845" stroke="'+p[2]+'" stroke-opacity=".65"/>'+
 '<rect x="80" y="220" width="490" height="82" rx="5" fill="url(#'+id+'plate)" stroke="#f6e8cb" stroke-width="2"/><text x="325" y="272" text-anchor="middle" fill="#20190f" font-family="Georgia,serif" font-size="37" font-style="italic">The Ghost Club</text>'+
 '<g transform="translate(690 218)" fill="#f1e7d3"><rect width="95" height="95"/><path fill="#15120d" d="M7 7h27v27H7zm6 6v15h15V13zm48-6h27v27H61zm6 6v15h15V13zM7 61h27v27H7zm6 6v15h15V67zm35-60h7v7h-7zm-7 18h14v7H41zm21 14h7v14h-7zm-21 7h7v14h-7zm21 21h7v7h-7zm14-14h7v14h-7z"/></g>'+
 '<text x="82" y="365" fill="#f4e9d5" font-family="Arial,sans-serif" font-size="17" letter-spacing="3">MEMBER STATUS</text><text x="360" y="365" fill="#fff" font-family="Georgia,serif" font-size="19">'+status+'</text>'+
 '<text x="82" y="405" fill="#f4e9d5" font-family="Arial,sans-serif" font-size="17" letter-spacing="3">VALID UNTIL</text><text x="360" y="405" fill="#fff" font-family="Georgia,serif" font-size="19">12 / 2030</text>'+
 '<text x="82" y="445" fill="#f4e9d5" font-family="Arial,sans-serif" font-size="17" letter-spacing="3">MEMBER LEVEL</text><text x="360" y="445" fill="#fff" font-family="Georgia,serif" font-size="19">'+tier.toUpperCase()+'</text>'+
 '<text x="82" y="485" fill="#f4e9d5" font-family="Arial,sans-serif" font-size="17" letter-spacing="3">MEMBER REFERENCE</text><text x="360" y="485" fill="#fff" font-family="Georgia,serif" font-size="19">'+serial+'</text>'+
 crest(730,365,.52)+'<text x="82" y="515" fill="#e6d6b7" fill-opacity=".75" font-family="Arial,sans-serif" font-size="10" letter-spacing="4">DISCIPLINE · KNOWLEDGE · POWER</text></svg>';
 return '<section class="digital-card-section"><div class="digital-card-heading"><div><p class="eyebrow">THE GHOST CLUB · PRIVATE MEMBERSHIP</p><h2>'+member+'</h2><p>Level '+level+' · '+tier+'</p></div><span class="card-live-status '+(status==="ACTIVE"?"":"is-inactive")+'"><i></i>'+status+' MEMBERSHIP</span></div>'+
 '<div class="digital-card-scene"><div class="digital-card tier-'+tier.toLowerCase()+'" id="member-card" tabindex="0" role="button" aria-label="Flip membership card" data-action="cardFlip"><div class="digital-card-face digital-card-front">'+front+'</div><div class="digital-card-face digital-card-back">'+back+'</div></div></div>'+
 '<div class="digital-card-controls"><button class="gold-btn" type="button" data-action="cardCopy" data-copy="'+serial+'">Copy member ID</button><button class="ghost-btn" type="button" data-action="cardFlip">View reverse</button><span class="digital-card-hint">Official digital membership identity</span></div></section>';
};