/* app-shell.js — 온커피로그 5탭 공통 App Shell 동작 (2026-12-09 v149)
 *
 * 탭: 커피 찾기(index·farms) · 내 커피로그(log) · 매거진(hotissues·guide·columns·research)
 *     · 대회 일정(competitions) · 카페·로스터(qr·importers)
 *
 * 1) 지금 페이지의 탭·서브탭 표시와 이름(KO/EN/JA)
 * 2) 탭 이동은 같은 브라우저 탭 안에서, 히스토리가 무한히 쌓이지 않게
 *    - 커피 찾기 → 다른 탭: 일반 이동(뒤로가기 = 커피 찾기)
 *    - 다른 탭 → 다른 탭: location.replace (히스토리 한 칸 유지)
 *    - 다른 탭 → 커피 찾기: 커피 찾기에서 들어온 흐름이면 history.back()
 *    - 다른 탭으로 바로 들어온 경우(검색·공유 링크)에는 뒤로가기가 커피 찾기로
 * 3) 모달·바텀시트 뒤로가기: 열 때 pushState, 뒤로가기에서는 모달만 닫기
 *    window.OCLShell.openModal(key, onBack) / closeModal(key)
 * 4) 지도 화면의 수확 레이더 독이 하단 5탭에 가리지 않도록 높이를 실제 화면에 맞춤
 * 5) 매거진 검색 — input[data-ocl-mag-search]가 카드/글을 실시간으로 거릅니다
 */
(function () {
  "use strict";
  if (window.OCLShell) return;

  /* ---------------- 0) 지금 페이지 ---------------- */
  var path = location.pathname;
  var segs = path.split("/").filter(function (s) { return s.length > 0; });
  var file = segs.length ? segs[segs.length - 1] : "";
  var dir = segs.length > 1 ? segs[segs.length - 2] : "";
  var depth = 0;
  if (/\.html?$/i.test(file)) depth = segs.length - 1;
  else if (segs.length && (file === "columns" || file === "research")) depth = segs.length - 1;
  else if (segs.length) depth = segs.length;
  var BASE = depth > 0 ? new Array(depth + 1).join("../") : "";

  var key = file.toLowerCase();
  if (dir === "columns" || dir === "research") key = dir;
  if (key === "") key = "";

  var PAGES = {
    "": { tab: "explore", sub: "map" },
    "index.html": { tab: "explore", sub: "map" },
    "farms.html": { tab: "explore", sub: "list" },
    "log.html": { tab: "log" },
    "hotissues.html": { tab: "magazine", sub: "hot" },
    "guide.html": { tab: "magazine", sub: "guide" },
    "columns": { tab: "magazine", sub: "column" },
    "research": { tab: "magazine", sub: "research" },
    "research.html": { tab: "magazine", sub: "research" },
    "competitions.html": { tab: "events" },
    "qr.html": { tab: "biz", sub: "qr" },
    "importers.html": { tab: "biz", sub: "importers" }
  };
  var PAGE = PAGES[key] || { tab: null, sub: null };

  var HREF = {
    explore: BASE || "./",
    log: BASE + "log.html",
    magazine: BASE + "hotissues.html",
    events: BASE + "competitions.html",
    biz: BASE + "qr.html"
  };

  /* ---------------- 1) 이름 (KO/EN/JA) ---------------- */
  var LABEL = {
    ko: {
      tabs: { explore: "커피 찾기", log: "내 커피로그", magazine: "매거진", events: "커피행사달력", biz: "카페·로스터" },
      desk: { explore: "커피 찾기", log: "내 커피로그", magazine: "매거진", events: "커피행사달력", biz: "카페·로스터" },
      subs: { map: "지도 보기", list: "농장 목록", hot: "핫이슈", guide: "입문 가이드", column: "칼럼", research: "연구·논문", qr: "카페 QR 만들기", importers: "국내 생두 수입사" },
      search: "제목·내용에서 검색",
      emptyTitle: "검색 결과가 없습니다",
      emptyBody: "다른 낱말로 찾아보세요. 예: 워시드, 게이샤, 로스팅"
    },
    en: {
      tabs: { explore: "Explore", log: "My Log", magazine: "Magazine", events: "Events", biz: "Cafe·Roast" },
      desk: { explore: "Explore", log: "My Log", magazine: "Magazine", events: "Competitions", biz: "Cafe·Roaster" },
      subs: { map: "Map", list: "Farms", hot: "Hot", guide: "Guide", column: "Columns", research: "Research", qr: "Cafe QR", importers: "Importers" },
      search: "Search titles and text",
      emptyTitle: "No results",
      emptyBody: "Try another word, e.g. washed, geisha, roasting"
    },
    ja: {
      tabs: { explore: "探す", log: "マイログ", magazine: "記事", events: "大会", biz: "店舗·焙煎" },
      desk: { explore: "探す", log: "マイログ", magazine: "記事", events: "大会日程", biz: "店舗·焙煎" },
      subs: { map: "地図", list: "農園一覧", hot: "注目", guide: "入門", column: "コラム", research: "研究", qr: "カフェQR", importers: "輸入業者" },
      search: "タイトル・本文を検索",
      emptyTitle: "該当なし",
      emptyBody: "別の言葉でお試しください（例：ウォッシュド、ゲイシャ、焙煎）"
    }
  };

  function lang() {
    var l = document.documentElement.getAttribute("data-lang");
    if (!l) { try { l = localStorage.getItem("oncoffeelog.lang"); } catch (e) {} }
    return LABEL[l] ? l : "ko";
  }
  function L() { return LABEL[lang()]; }

  function paintNav() {
    var lab = L();
    /* 모바일 하단 5탭 */
    var bar = document.querySelector(".v2tabbar");
    if (bar) {
      Array.prototype.forEach.call(bar.querySelectorAll("a[data-v2tab]"), function (a) {
        var k = a.getAttribute("data-v2tab");
        var on = k === PAGE.tab;
        a.classList.toggle("on", on);
        if (on) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
        var s = a.querySelector("span:not([class])") || a.querySelector("span");
        if (s && lab.tabs[k] && s.textContent !== lab.tabs[k]) s.textContent = lab.tabs[k];
      });
    }
    /* 데스크톱 상단 5탭 */
    Array.prototype.forEach.call(document.querySelectorAll(".ocl-topnav a[data-v2tab]"), function (a) {
      var k = a.getAttribute("data-v2tab");
      if (lab.desk[k] && a.textContent !== lab.desk[k]) a.textContent = lab.desk[k];
      var on = k === PAGE.tab;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    /* 서브탭 */
    Array.prototype.forEach.call(document.querySelectorAll(".ocl-subtabs a[data-ocl-sub]"), function (a) {
      var k = a.getAttribute("data-ocl-sub");
      if (lab.subs[k] && a.textContent !== lab.subs[k]) a.textContent = lab.subs[k];
      var on = k === PAGE.sub;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    /* 검색창 안내문 · 결과 없음 */
    Array.prototype.forEach.call(document.querySelectorAll("input[data-ocl-mag-search]"), function (inp) {
      inp.setAttribute("placeholder", lab.search);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-ocl-mag-empty] b"), function (b) { b.textContent = lab.emptyTitle; });
    Array.prototype.forEach.call(document.querySelectorAll("[data-ocl-mag-empty] span"), function (b) { b.textContent = lab.emptyBody; });
  }

  /* ---------------- 2) 탭 이동 히스토리 ---------------- */
  function tabOfPath(p) {
    var f = String(p || "").split("/").filter(Boolean);
    var last = f.length ? f[f.length - 1].toLowerCase() : "";
    var d = f.length > 1 ? f[f.length - 2].toLowerCase() : "";
    if (last === "" || last === "index.html" || last === "farms.html") return "explore";
    if (last === "log.html") return "log";
    if (last === "hotissues.html" || last === "guide.html" || last === "research.html" || d === "columns" || d === "research" || last === "columns") return "magazine";
    if (last === "competitions.html") return "events";
    if (last === "qr.html" || last === "importers.html") return "biz";
    return null;
  }

  var CHAIN_KEY = "ocl.tabchain";
  var chain = (function () {
    var refTab = null;
    try {
      if (document.referrer) {
        var u = new URL(document.referrer);
        if (u.origin === location.origin) refTab = tabOfPath(u.pathname);
      }
    } catch (e) { refTab = null; }
    if (PAGE.tab === "explore") return "explore";
    if (refTab === "explore") return "explore";
    var saved = null;
    try { saved = sessionStorage.getItem(CHAIN_KEY); } catch (e) { saved = null; }
    return saved === "explore" ? "explore" : "external";
  })();
  try { sessionStorage.setItem(CHAIN_KEY, chain); } catch (e) {}

  /* 다른 탭으로 바로 들어왔을 때 — 뒤로가기 한 번이 커피 찾기로 가도록 자리 하나를 만듭니다 */
  (function seedBackEntry() {
    if (!PAGE.tab || PAGE.tab === "explore") return;
    if (chain === "explore") return;
    var seen = null;
    try { seen = sessionStorage.getItem("ocl.entry." + location.pathname); } catch (e) {}
    if (seen) return;
    try {
      sessionStorage.setItem("ocl.entry." + location.pathname, "1");
      history.replaceState({ oclShell: "base" }, "", location.href);
      history.pushState({ oclShell: "tab" }, "", location.href);
    } catch (e) {}
  })();

  function scrollTop() {
    try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) { window.scrollTo(0, 0); }
  }

  function bindNav() {
    document.addEventListener("click", function (e) {
      var a = e.target.closest("a[data-v2tab]");
      if (!a) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return; /* 새 탭은 손님이 직접 고를 때만 */
      var target = a.getAttribute("data-v2tab");
      var cur = PAGE.tab;
      if (!cur || target === cur) {
        if (target === cur && !(cur === "explore" && PAGE.sub === "list")) {
          e.preventDefault();
          scrollTop();
        }
        return;
      }
      /* 다른 탭 → 커피 찾기: 커피 찾기에서 들어온 흐름이면 뒤로 한 번으로 */
      if (target === "explore") {
        if (chain === "explore" && history.length > 1) {
          e.preventDefault();
          history.back();
        }
        return;
      }
      /* 다른 탭 → 다른 탭: 히스토리에 쌓지 않고 그 자리를 바꿉니다 */
      if (cur !== "explore") {
        e.preventDefault();
        location.replace(a.href);
      }
    });
  }

  /* ---------------- 3) 모달 뒤로가기 ---------------- */
  var stack = [];
  var lastBackAt = 0;

  function openModal(mkey, onBack) {
    if (!mkey) return;
    for (var i = 0; i < stack.length; i++) if (stack[i].key === mkey) return;
    var push = function () {
      stack.push({ key: mkey, onBack: typeof onBack === "function" ? onBack : null });
      try { history.pushState({ oclModal: mkey }, ""); } catch (e) {}
    };
    if (Date.now() - lastBackAt < 160) setTimeout(push, 180);
    else push();
  }

  function closeModal(mkey) {
    var i = -1;
    for (var j = stack.length - 1; j >= 0; j--) { if (stack[j].key === mkey) { i = j; break; } }
    if (i < 0) return false;
    stack.splice(i, 1);
    var st = history.state;
    if (st && st.oclModal === mkey) {
      lastBackAt = Date.now();
      try { history.back(); } catch (e) {}
    }
    return true;
  }

  window.addEventListener("popstate", function (e) {
    var top = stack[stack.length - 1];
    if (top) {
      var st = e.state;
      if (st && st.oclModal === top.key) return;
      stack.pop();
      try { if (top.onBack) top.onBack(); } catch (err) {}
      return;
    }
    /* 바로 들어온 다른 탭에서 뒤로가기 → 커피 찾기 */
    if (e.state && e.state.oclShell === "base" && PAGE.tab && PAGE.tab !== "explore") {
      try { location.replace(HREF.explore); } catch (err) {}
    }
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
    var top = hero.getBoundingClientRect().top + (window.scrollY || window.pageYOffset || 0);
    var h = Math.round((window.innerHeight || document.documentElement.clientHeight) - top - tabbarHeight());
    if (h < 240) return;
    hero.style.minHeight = "0";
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
  document.addEventListener("ci:lang", function () { try { paintNav(); } catch (e) {} scheduleFit(); });

  /* 공지 배너·필터 바 높이가 바뀌면(접기·펼치기·늦은 삽입) 지도 높이를 다시 맞춥니다 */
  (function watchBars() {
    if (!window.ResizeObserver) return;
    var t = 0;
    var again = function () {
      clearTimeout(t);
      t = setTimeout(function () { try { fitHero(); } catch (e) {} }, 90);
    };
    [".ci-notice", "#sitehead", ".v2head", ".topbar", ".ocl-subtabs", ".v2filter"].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      try { new ResizeObserver(again).observe(el); } catch (e) {}
    });
  })();

  (function watchApp() {
    var app = document.getElementById("app");
    if (!app || !window.MutationObserver) return;
    try {
      new MutationObserver(function () { try { fitHero(); } catch (e) {} })
        .observe(app, { attributes: true, attributeFilter: ["class"] });
    } catch (e) {}
  })();

  /* ---------------- 5) 매거진 검색 ---------------- */
  function initMagSearch() {
    var input = document.querySelector("input[data-ocl-mag-search]");
    if (!input) return;
    var box = input.closest(".ocl-search");
    var clearBtn = box ? box.querySelector(".x") : null;
    var empty = document.querySelector("[data-ocl-mag-empty]");

    function syncBox() { if (box) box.classList.toggle("has-q", !!input.value); }
    if (clearBtn) clearBtn.addEventListener("click", function () {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    });

    /* 이미 검색이 있는 페이지(연구·논문)는 그 검색창에 그대로 넘깁니다 */
    if (input.getAttribute("data-ocl-mode") === "sync") {
      var target = document.querySelector(input.getAttribute("data-ocl-target"));
      input.addEventListener("input", function () {
        syncBox();
        if (target) {
          target.value = input.value;
          target.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      return;
    }

    var sel = input.getAttribute("data-ocl-items") || "";
    var items = sel ? Array.prototype.slice.call(document.querySelectorAll(sel)) : [];
    if (!items.length) { syncBox(); return; }

    function apply() {
      var q = input.value.trim().toLowerCase();
      var shown = 0;
      items.forEach(function (el) {
        var hay = (el.textContent || "").toLowerCase();
        var hit = !q || hay.indexOf(q) !== -1;
        el.classList.toggle("ocl-hide", !hit);
        if (hit) shown++;
      });
      /* 글이 모두 걸러진 섹션은 제목까지 함께 감춥니다 */
      var groups = [];
      items.forEach(function (el) {
        var sec = el.closest ? el.closest("section") : null;
        if (sec && groups.indexOf(sec) < 0) groups.push(sec);
      });
      groups.forEach(function (sec) {
        var own = items.filter(function (el) { return sec.contains(el); });
        var any = own.some(function (el) { return !el.classList.contains("ocl-hide"); });
        sec.classList.toggle("ocl-hide", !any);
      });
      if (empty) empty.classList.toggle("ocl-hide", shown > 0 || !q);
      syncBox();
    }

    input.addEventListener("input", apply);
    syncBox();
  }

  /* ---------------- 6) 언어·＋ 단추가 없는 페이지 보완 ---------------- */
  function ensureLangPill() {
    if (document.querySelector(".cilang")) return; /* i18n.js가 이미 채운 언어 단추 */
    if (document.querySelector(".ocl-lang")) return;
    var host = document.querySelector("header .topright") || document.querySelector("header .head .topright") || document.querySelector("header");
    if (!host) return;
    var cur = lang();
    var pill = document.createElement("span");
    pill.className = "ocl-lang";
    pill.setAttribute("role", "group");
    pill.setAttribute("aria-label", "Language");
    ["ko", "en", "ja"].forEach(function (l) {
      var a = document.createElement("a");
      a.href = "?lang=" + l;
      a.setAttribute("data-lang", l);
      a.setAttribute("lang", l);
      a.textContent = l.toUpperCase();
      if (l === cur) a.className = "on";
      a.addEventListener("click", function (e) {
        e.preventDefault();
        try { localStorage.setItem("oncoffeelog.lang", l); } catch (err) {}
        document.documentElement.setAttribute("data-lang", l);
        document.documentElement.setAttribute("lang", l);
        try { document.dispatchEvent(new CustomEvent("ci:lang", { detail: { lang: l } })); } catch (err) {}
        paintNav();
        var bs = pill.querySelectorAll("a");
        for (var i = 0; i < bs.length; i++) bs[i].classList.toggle("on", bs[i].getAttribute("data-lang") === l);
      });
      pill.appendChild(a);
    });
    /* ＋ 단추보다 왼쪽에 — 오른쪽 끝은 항상 ＋ */
    var plus = host.querySelector("[data-farmreq], .tbtn, .ocl-plus");
    if (plus) host.insertBefore(pill, plus);
    else host.appendChild(pill);
  }
  window.OCLShell = {
    page: PAGE.tab,
    sub: PAGE.sub,
    base: BASE,
    href: HREF,
    openModal: openModal,
    closeModal: closeModal,
    refit: scheduleFit,
    paintTabs: paintNav
  };

  /* ?place= 같은 주소로 들어와 카드가 이미 열려 있으면 — 뒤로가기 한 번으로 카드만 닫히게 */
  function adoptDeepLinkCard() {
    if (!document.getElementById("app")) return;
    var tries = 0;
    var t = setInterval(function () {
      tries++;
      var app = document.getElementById("app");
      var open = app && app.classList.contains("has-sel");
      if (open) {
        clearInterval(t);
        var st = history.state;
        if (st && st.oclModal) return;
        openModal("detail", function () {
          var b = document.querySelector("#sheet [data-back], #sheet .close, .sheetwrap [data-back]");
          if (b) { try { b.click(); return; } catch (e) {} }
          app.classList.remove("has-sel");
        });
        return;
      }
      if (tries > 24) clearInterval(t);
    }, 150);
  }

  function boot() {
    try { paintNav(); } catch (e) {}
    try { bindNav(); } catch (e) {}
    try { initMagSearch(); } catch (e) {}
    try { ensureLangPill(); } catch (e) {}
    try { adoptDeepLinkCard(); } catch (e) {}
    scheduleFit();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("load", function () { try { paintNav(); } catch (e) {} scheduleFit(); });
})();
