/* shared/ig-cta.js — 인스타그램 CTA·푸터 링크 클릭 → GA4 instagram_outbound_click (2026-12-24)
 *
 * · 위치 구분: 링크의 data-ig-cta 값(home_hero · farms_archive · roasting_footer), 없으면 footer
 * · gtag 가 없으면(광고 차단 등) 조용히 넘어갑니다.
 * · index.html · farms.html · columns/roasting.html 에서 불러옵니다.
 */
(function () {
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="https://www.instagram.com/oncoffeelog"]') : null;
    if (!a || typeof gtag !== "function") return;
    gtag("event", "instagram_outbound_click", {
      cta_location: a.getAttribute("data-ig-cta") || "footer",
      link_url: a.href,
      link_text: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80)
    });
  }, true);
})();
