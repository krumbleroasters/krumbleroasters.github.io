/* app-shell.js — 온커피로그 4개 탭 공통 App Shell 동작 (2026-12-09)
 *
 * 1) 하단 4탭의 '지금 페이지' 표시와 이름(KO/EN/JA)
 * 2) 탭 이동은 같은 브라우저 탭 안에서, 히스토리가 무한히 쌓이지 않게
 *    - 커피 지도 → 다른 탭: 일반 이동(뒤로가기 = 커피 지도)
 *    - 다른 탭 → 다른 탭: location.replace (히스토리 한 칸 유지)
 *    - 다른 탭 → 커피 지도: 커피 지도에서 들어온 흐름이면 history.back()
 * 3) 모달·바텀시트 뒤로가기: 열 때 pushState, 뒤로가기에서는 모달만 닫기
 *    window.OCLShell.openModal(key, onBack) / closeModal(key)
 * 4) 지도 화면의 수확 레이더 독이 하단 4탭에 가리지 않도록 높이를 실제 화면에 맞춤
 */
(function () {
  "use strict";
  if (window.OCLShell) return;

  var TABS = { map: "./", log: "log.html", qr: "qr.html", farms: "farms.html" };
  var LABEL = {
    ko: { map: "커피 지도", log: "내 커피 기록", qr: "카페 QR", farms: "농장 아카이브" },
    en: { map: "Coffee map", log: "My coffee log", qr: "Cafe QR", farms: "Farm archive" },
    ja: { map: "コーヒーマップ", log: "コーヒー記録", qr: "カフェQR", farms: "農園アーカイブ" }
  };
  var CHAIN_KEY = "ocl.tabchain";

  function keyOfPath(path) {
    var p = String(path || "").split("/").pop() || "";
    p = p.toLowerCase();
    if (p === "" || p === "index.html") return "map";
    if (p === "log.html") return "log";
    if (p === "qr.html") return "qr";
    if (p === "farms.html") return "farms";
    return null;
  }

  var here = keyOfPath(location.pathname) || null;

  /* ---------------- 1) 하단 4탭 표시 ---------------- */
  function lang() {
    var l = document.documentElement.getAttribute("data-lang") || "";
    return LABEL[l] ? l : "ko";
  }

  function paintTabs() {
    var nav = document.querySelector(".v2tabbar");
    if (!nav) return;
    var lab = LABEL[lang()];
    Array.prototype.forEach.call(nav.querySelectorAll("a[data-v2tab]"), function (a) {
      var k = a.getAttribute("data-v2tab");
      var on = k === here;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
      var s = a.querySelector("span");
      if (s && lab[k] && s.textContent !== lab[k]) s.textContent = lab[k];
    });
  }

  window.addEventListener("ci:lang", function () { try { paintTabs(); } catch (e) {} });
  document.addEventListener("ci:lang", function () { try { paintTabs(); } catch (e) {} });

  /* ---------------- 2) 탭 이동 히스토리 ---------------- */
  function tabChain() {
    var ref = null;
    try {
      if (document.referrer) {
        var u = new URL(document.referrer);
        if (u.origin === location.origin) ref = keyOfPath(u.pathname);
      }
    } catch (e) { ref = null; }

    var chain = null;
    try { chain = sessionStorage.getItem(CHAIN_KEY); } catch (e) { chain = null; }

    /* 커피 지도에서 들어온 탭 이동이면 그 흐름의 기준은 '지도'입니다. */
    if (ref) chain = (here === "map") ? "map" : (chain || "external");
    else chain = (here === "map") ? "map" : "external";

    try { sessionStorage.setItem(CHAIN_KEY, chain); } catch (e) {}
    return chain;
  }

  var chain = tabChain();

  function bindTabNav() {
    var nav = document.querySelector(".v2tabbar");
    if (!nav) return;
    nav.addEventListener("click", function (e) {
      var a = e.target.closest("a[data-v2tab]");
      if (!a) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return; /* 새 탭은 손님이 직접 고를 때만 */
      var target = a.getAttribute("data-v2tab");
      if (target === here) {
        e.preventDefault();
        try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (err) { window.scrollTo(0, 0); }
        return;
      }
      /* 다른 탭 → 커피 지도: 지도에서 들어온 흐름이면 뒤로 한 번으로 돌아갑니다 */
      if (target === "map" && chain === "map" && history.length > 1) {
        e.preventDefault();
        history.back();
        return;
      }
      /* 다른 탭 → 다른 탭: 히스토리에 쌓지 않고 그 자리를 바꿉니다 */
      if (here !== "map" && target !== "map") {
        e.preventDefault();
        location.replace(a.href);
      }
    });
  }

  /* ---------------- 3) 모달 뒤로가기 ---------------- */
  var stack = [];
  var lastBackAt = 0;

  function openModal(key, onBack) {
    if (!key) return;
    for (var i = 0; i < stack.length; i++) if (stack[i].key === key) return;
    var push = function () {
      stack.push({ key: key, onBack: typeof onBack === "function" ? onBack : null });
      try { history.pushState({ oclModal: key }, ""); } catch (e) {}
    };
    /* 방금 closeModal로 history.back()을 걸었다면 그 이동이 끝난 뒤에 쌓습니다 */
    if (Date.now() - lastBackAt < 160) setTimeout(push, 180);
    else push();
  }

  function closeModal(key) {
    var i = -1;
    for (var j = stack.length - 1; j >= 0; j--) { if (stack[j].key === key) { i = j; break; } }
    if (i < 0) return false;
    stack.splice(i, 1);
    var st = history.state;
    if (st && st.oclModal === key) {
      lastBackAt = Date.now();
      try { history.back(); } catch (e) {}
    }
    return true;
  }

  window.addEventListener("popstate", function (e) {
    var top = stack[stack.length - 1];
    if (!top) return;
    var st = e.state;
    if (st && st.oclModal === top.key) return;
    stack.pop();
    try { if (top.onBack) top.onBack(); } catch (err) {}
  });

  /* ---------------- 4) 지도 화면 높이 맞춤 ---------------- */
  function tabbarHeight() {
    if (window.matchMedia("(min-width:1024px)").matches) return 0;
    var t = document.querySelector(".v2tabbar");
    return t ? t.offsetHeight : 0;
  }

  function fitHero() {
    var hero = document.querySelector(".v2map .hero");
    if (!hero) return;
    var app = document.getElementById("app");
    var clear = function () { hero.style.height = ""; hero.style.minHeight = ""; };
    if (app && app.classList.contains("has-sel")) { clear(); return; }
    if (window.matchMedia("(min-width:1024px)").matches) { clear(); return; }
    var top = hero.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0);
    var h = Math.round((window.innerHeight || document.documentElement.clientHeight) - top - tabbarHeight());
    if (h < 240) return;
    hero.style.minHeight = "0";   /* CSS min-height:380px가 화면보다 크면 독이 하단 탭에 가립니다 */
    hero.style.height = h + "px";
  }

  function scheduleFit() {
    if (!document.querySelector(".v2map .hero")) return;
    try { fitHero(); } catch (e) {}
    setTimeout(function () { try { fitHero(); } catch (e) {} }, 120);
    setTimeout(function () { try { fitHero(); } catch (e) {} }, 600);
    setTimeout(function () { try { fitHero(); } catch (e) {} }, 1400);
  }

  window.addEventListener("resize", scheduleFit, { passive: true });
  window.addEventListener("orientationchange", scheduleFit, { passive: true });
  window.addEventListener("pageshow", scheduleFit);
  document.addEventListener("ci:siteconfig", scheduleFit);

  /* 상세 카드를 열고 닫으면(app.has-sel) 지도 높이 규칙이 달라지므로 다시 맞춥니다 */
  (function watchApp() {
    var app = document.getElementById("app");
    if (!app || !window.MutationObserver) return;
    try {
      new MutationObserver(function () { try { fitHero(); } catch (e) {} })
        .observe(app, { attributes: true, attributeFilter: ["class"] });
    } catch (e) {}
  })();

  window.OCLShell = {
    page: here,
    openModal: openModal,
    closeModal: closeModal,
    refit: scheduleFit,
    paintTabs: paintTabs
  };

  function boot() {
    try { paintTabs(); } catch (e) {}
    try { bindTabNav(); } catch (e) {}
    scheduleFit();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", function () { try { paintTabs(); } catch (e) {} scheduleFit(); });
})();
