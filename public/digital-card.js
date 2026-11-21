window.digitalCardMarkup = function(c) {
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
  const tiers = {
    SILVER: { label: "SILVER", edition: "SILVER EDITION", seal: "SILVER CREST" },
    GOLD: { label: "GOLD", edition: "GOLD EDITION", seal: "GOLD CREST" },
    PLATINUM: { label: "PLATINUM", edition: "PLATINUM EDITION", seal: "PLATINUM CREST" },
    DIAMOND: { label: "DIAMOND", edition: "DIAMOND EDITION", seal: "DIAMOND CREST" },
    BLACK: { label: "BLACK", edition: "BLACK EDITION", seal: "BLACK CREST" }
  };
  const rawTier = String(c.cardTier || c.tier || "SILVER").toUpperCase();
  const tier = tiers[rawTier] ? rawTier : "SILVER";
  const design = tiers[tier];
  const name = esc(c.memberName || "PRIVATE MEMBER");
  const designation = esc(c.designation || "PRIVATE MEMBER");
  const serial = esc(c.serialId || "PENDING");
  const watermark = esc(c.watermarkId || "PENDING");
  const status = String(c.cardStatus || "ACTIVE").toUpperCase();
  const active = status === "ACTIVE";
  return '<section class="digital-card-section">' +
    '<div class="digital-card-heading"><div><p class="eyebrow">THE GHOST CLUB · PRIVATE MEMBERSHIP</p><h2>' + name + '</h2><p>' + designation + ' · ' + design.label + ' membership credential</p></div><span class="card-live-status ' + (active ? '' : 'is-inactive') + '"><i></i> ' + esc(active ? 'ACTIVE CREDENTIAL' : status + ' CREDENTIAL') + '</span></div>' +
    '<div class="digital-card-scene"><div class="digital-card tier-' + tier.toLowerCase() + '" id="member-card" tabindex="0" role="button" aria-label="Flip ' + design.label + ' membership card" data-action="cardFlip">' +
      '<div class="digital-card-face digital-card-front"><div class="digital-card-shine"></div><div class="digital-card-orbit"></div>' +
        '<div class="digital-card-top"><div class="digital-card-brand"><span class="digital-card-crest">G</span><span>THE GHOST CLUB<small>PRIVATE MEMBERS HOUSE</small></span></div><span class="digital-card-edition">' + design.edition + '</span></div>' +
        '<div class="digital-card-center"><span class="digital-card-label">PRIVATE MEMBER IDENTITY</span><strong>' + name + '</strong><span class="digital-card-tier">' + designation + '</span></div>' +
        '<div class="digital-card-chip"><i></i><i></i><i></i><i></i></div>' +
        '<div class="digital-card-bottom"><div><small>MEMBER SERIAL</small><strong>' + serial + '</strong></div><div class="digital-card-seal"><small>MEMBERSHIP TIER</small><strong>' + design.label + '</strong></div></div>' +
        '<div class="digital-card-watermark">' + watermark + '</div><div class="digital-card-holo">✦<small>' + design.seal + '</small></div></div>' +
      '<div class="digital-card-face digital-card-back"><div class="digital-card-back-head">THE GHOST CLUB <span>MEMBER CREDENTIAL</span></div><div class="digital-card-back-pattern"></div><div class="digital-card-back-info"><small>UNIQUE MEMBER WATERMARK</small><strong>' + watermark + '</strong><small>IDENTITY REFERENCE</small><strong>' + serial + '</strong><small>ISSUED TIER</small><strong>' + design.label + '</strong></div><p>This is a membership identity credential. Payment functionality, if enabled in future, is provided separately by an authorised issuer.</p><div class="digital-card-back-foot">PRIVATE BY DESIGN <span>' + design.edition + '</span></div></div>' +
    '</div></div><div class="digital-card-controls"><button class="gold-btn" type="button" data-action="cardCopy" data-copy="' + serial + '">Copy member ID</button><button class="ghost-btn" type="button" data-action="cardFlip">Flip card</button><span class="digital-card-hint">Fixed design · Issued tier cannot be edited here</span></div></section>';
};
