window.digitalCardMarkup = function(c) {
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
  const name = esc(c.memberName), title = esc(c.designation || "PRIVATE MEMBER");
  const serial = esc(c.serialId || "PENDING"), watermark = esc(c.watermarkId || "PENDING");
  const coins = Number(c.coinBalance || 0).toLocaleString();
  return '<section class="digital-card-section">' +
    '<div class="digital-card-heading"><div><p class="eyebrow">THE GHOST CLUB · DIGITAL SOVEREIGN IDENTITY</p><h2>' + name + '</h2><p>' + title + ' · Personal member credential</p></div><span class="card-live-status"><i></i> ACTIVE MEMBER</span></div>' +
    '<div class="digital-card-scene"><div class="digital-card" id="member-card" tabindex="0" role="button" aria-label="Flip digital membership card" data-action="cardFlip">' +
      '<div class="digital-card-face digital-card-front"><div class="digital-card-shine"></div><div class="digital-card-orbit"></div>' +
        '<div class="digital-card-top"><div class="digital-card-brand"><span class="digital-card-crest">G</span><span>THE GHOST CLUB<small>PRIVATE MEMBERS HOUSE</small></span></div><span class="digital-card-edition">BLACK<br>EDITION</span></div>' +
        '<div class="digital-card-center"><span class="digital-card-label">SOVEREIGN MEMBER IDENTITY</span><strong>' + name + '</strong><span class="digital-card-tier">' + title + '</span></div>' +
        '<div class="digital-card-chip"><i></i><i></i><i></i><i></i></div>' +
        '<div class="digital-card-bottom"><div><small>MEMBER SERIAL</small><strong>' + serial + '</strong></div><div class="digital-card-balance"><small>CLUB WALLET</small><strong>' + coins + ' <i>COINS</i></strong></div></div>' +
        '<div class="digital-card-watermark">' + watermark + '</div><div class="digital-card-holo">✦<small>IDENTITY SEAL</small></div></div>' +
      '<div class="digital-card-face digital-card-back"><div class="digital-card-back-head">THE GHOST CLUB <span>MEMBER CREDENTIAL</span></div><div class="digital-card-back-pattern"></div><div class="digital-card-back-info"><small>UNIQUE WATERMARK</small><strong>' + watermark + '</strong><small>IDENTITY REFERENCE</small><strong>' + serial + '</strong></div><p>This credential is personal and non-transferable. Membership must be verified by an authorised club system.</p><div class="digital-card-back-foot">PRIVATE BY DESIGN <span>BLACK EDITION</span></div></div>' +
    '</div></div><div class="digital-card-controls"><button class="gold-btn" type="button" data-action="cardCopy" data-copy="' + serial + '">Copy member ID</button><button class="ghost-btn" type="button" data-action="cardFlip">Flip card</button><span class="digital-card-hint">Tap the card to inspect both sides</span></div></section>';
};
