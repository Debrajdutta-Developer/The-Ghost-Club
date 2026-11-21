/* Optional GA4 integration. Disabled until a Measurement ID is configured and visitor consents. */
(() => {
  const measurementId = String(window.GHOST_GA_MEASUREMENT_ID || "").trim();
  const consentKey = "ghost_analytics_consent_v1";
  let initialized = false;

  function loadAnalytics() {
    if (initialized || !/^G-[A-Z0-9]+$/.test(measurementId)) return;
    initialized = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function(){ window.dataLayer.push(arguments); };
    window.gtag("consent", "default", {
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied"
    });
    window.gtag("js", new Date());
    window.gtag("config", measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
    document.head.appendChild(script);
    trackPageView();
  }

  function trackPageView() {
    if (!initialized || typeof window.gtag !== "function") return;
    window.gtag("event", "page_view", {
      page_location: location.href,
      page_title: document.title
    });
  }

  function showConsent() {
    if (document.getElementById("gc-analytics-consent")) return;
    const banner = document.createElement("aside");
    banner.id = "gc-analytics-consent";
    banner.className = "gc-consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-label", "Optional analytics consent");
    banner.innerHTML = '<div><strong>Privacy choices</strong><p>Optional, privacy-limited website analytics help us understand general site usage. No analytics is loaded unless you choose to allow it. Do not submit personal, payment or identity details through analytics.</p></div><div class="gc-consent-actions"><button type="button" data-gc-consent="declined">Decline</button><button type="button" data-gc-consent="accepted">Allow analytics</button></div>';
    document.body.appendChild(banner);
    banner.addEventListener("click", event => {
      const button = event.target.closest("[data-gc-consent]");
      if (!button) return;
      const choice = button.dataset.gcConsent;
      try { localStorage.setItem(consentKey, choice); } catch (_) {}
      banner.remove();
      if (choice === "accepted") loadAnalytics();
    });
  }

  const choice = (() => { try { return localStorage.getItem(consentKey); } catch (_) { return null; } })();
  if (choice === "accepted") loadAnalytics();
  else if (choice !== "declined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showConsent, {once:true});
    else showConsent();
  }

  window.addEventListener("hashchange", trackPageView);
  window.GhostAnalytics = {
    event(name, params = {}) {
      if (!initialized || typeof name !== "string" || !/^[a-zA-Z0-9_]{1,40}$/.test(name)) return;
      const safe = {};
      for (const [key, value] of Object.entries(params)) {
        if (!/^(category|label|value|currency|method|status)$/.test(key)) continue;
        if (typeof value === "string" && value.length <= 60) safe[key] = value;
        else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
      }
      window.gtag("event", name, safe);
    }
  };
})();
