/* ==========================================================================
   온커피로그 v2.0 UI/UX 시안 — 동작 보강 스크립트 (feat/v2-ui-preview 전용)
   라이브(main)에는 올리지 않습니다.

   index.html 이 먼저 그리는 기존 함수(renderChips · renderSheet · drawPins · psRender)를
   감싸서, 화면을 새로 그릴 때마다 v2 필터 바와 사진 검색 패널이 같은 상태를 보게 합니다.
   기존 기능(Leaflet 지도 · 검색 · QR · 후기 · 패스포트)은 손대지 않습니다.
   ========================================================================== */
(function () {
  "use strict";

  var D = document;
  var $ = function (s, el) { return (el || D).querySelector(s); };
  var lang = function () {
    return (window.CI && window.CI.i18n && window.CI.i18n.lang) ||
      D.documentElement.getAttribute("data-lang") || "ko";
  };
  var T = {
    ko: { count: function (n) { return "<b>" + n.toLocaleString() + "</b>\u00a0곳"; }, all: "국가 · 전체",
          kind: { all: "전체", farm: "농장", region: "산지" }, award: "옥션·수상작", reset: "초기화", proc: "가공" },
    en: { count: function (n) { return "<b>" + n.toLocaleString() + "</b>\u00a0places"; }, all: "Country · All",
          kind: { all: "All", farm: "Farms", region: "Origins" }, award: "Auction & awards", reset: "Reset", proc: "Process" },
    ja: { count: function (n) { return "<b>" + n.toLocaleString() + "</b>\u00a0か所"; }, all: "国 · すべて",
          kind: { all: "すべて", farm: "農園", region: "産地" }, award: "オークション・受賞", reset: "リセット", proc: "精製" }
  };
  function t(k) { var l = T[lang()] || T.ko; return l[k]; }

  /* ======================================================================
     ① 필터 바 — 전체/농장/산지 · 국가 · 🏆 옥션 · 초기화 · 결과 수
     ====================================================================== */
  var bar = {
    root: $("#v2filter"),
    strip: $("#v2strip"),
    kind: $("#kindChips"),
    country: $("#countrySelect"),
    award: $("#awardChip"),
    reset: $("#resetChip"),
    count: $("#v2Count")
  };

  function placeCount() {
    try { return window.visibleItems ? visibleItems().length : 0; } catch (e) { return 0; }
  }

  function fillCountries() {
    if (!bar.country || typeof CAT === "undefined" || !CAT.places || !CAT.places.length) return;
    var counts = new Map(), beans = new Map();
    CAT.places.forEach(function (p) {
      counts.set(p.country, (counts.get(p.country) || 0) + 1);
      beans.set(p.country, (beans.get(p.country) || 0) + (p.beanCount || 0));
    });
    var list = Array.from(counts.keys())
      .sort(function (a, b) { return (beans.get(b) || 0) - (beans.get(a) || 0); });
    var cur = state.filter.indexOf("country:") === 0 ? state.filter.slice(8) : "all";
    var html = '<option value="all">' + t("all") + "</option>";
    list.forEach(function (c) {
      html += '<option value="' + escapeAttr(c) + '">' + escapeText(c) + "</option>";
    });
    bar.country.innerHTML = html;
    bar.country.value = list.indexOf(cur) >= 0 ? cur : "all";
  }

  function escapeText(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function escapeAttr(s) { return escapeText(s); }

  function syncBar() {
    if (!bar.root) return;
    /* 전체 / 농장 / 산지 */
    var L = T[lang()] || T.ko;
    var kind = (typeof state !== "undefined" && state.kind) || "all";
    Array.prototype.forEach.call(bar.kind.querySelectorAll("[data-kind]"), function (b) {
      var k = b.getAttribute("data-kind");
      var on = k === kind;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      if (L.kind[k] && b.textContent !== L.kind[k]) b.textContent = L.kind[k];
    });
    if (bar.award) {
      var al = bar.award.querySelector("span[aria-hidden]");
      bar.award.textContent = "";
      if (al) bar.award.appendChild(al);
      bar.award.appendChild(document.createTextNode(" " + L.award));
    }
    if (bar.reset) bar.reset.textContent = L.reset;
    var pl = D.querySelector(".v2plabel");
    if (pl) pl.textContent = L.proc;
    /* 국가 */
    fillCountries();
    if (bar.country) bar.country.classList.toggle("on", state.filter.indexOf("country:") === 0);
    /* 옥션 */
    var auc = state.filter === "auction";
    if (bar.award) bar.award.setAttribute("aria-pressed", auc ? "true" : "false");
    /* 초기화 — 하나라도 좁혀져 있으면 보입니다 */
    var narrowed = kind !== "all" || (state.filter && state.filter !== "all") ||
      (state.proc && state.proc !== "all") || state.procDetail;
    if (bar.reset) bar.reset.hidden = !narrowed;
    /* 결과 수 */
    if (bar.count) {
      var n = placeCount();
      bar.count.innerHTML = state.ready ? t("count")(n) : "";
    }
  }
  window.__v2syncBar = syncBar;

  function rerender() {
    renderChips();
    renderSheet();
    drawPins();
    fitVisible();
    syncUrl();
    syncBar();
  }

  function setKind(k) {
    if (!k || state.kind === k) return;
    state.kind = k;
    state.bean = null; state.place = null; state.results = null; state._back = null;
    rerender();
  }

  function setCountry(v) {
    state.filter = !v || v === "all" ? "all" : "country:" + v;
    state.bean = null; state.place = null; state.results = null; state._back = null;
    state.query = ""; if (window.qEl) qEl.value = "";
    rerender();
  }

  function toggleAward() {
    state.filter = state.filter === "auction" ? "all" : "auction";
    state.bean = null; state.place = null; state.results = null; state._back = null;
    state.query = ""; if (window.qEl) qEl.value = "";
    rerender();
  }

  function resetAll() {
    state.filter = "all";
    state.kind = "all";
    state.proc = "all";
    state.procDetail = "";
    state.query = "";
    state.bean = null; state.place = null; state.results = null; state._back = null;
    if (window.qEl) qEl.value = "";
    if (window.sugEl) sugEl.classList.remove("on");
    rerender();
  }
  window.__v2resetAll = resetAll;

  if (bar.root) {
    bar.kind.addEventListener("click", function (e) {
      var b = e.target.closest("[data-kind]");
      if (b) setKind(b.getAttribute("data-kind"));
    });
    bar.country.addEventListener("change", function () { setCountry(bar.country.value); });
    bar.award.addEventListener("click", toggleAward);
    bar.reset.addEventListener("click", resetAll);
  }

  /* 기존 함수를 감싸서, 화면을 다시 그릴 때마다 필터 바도 같이 맞춥니다 */
  if (typeof renderChips === "function") {
    var _renderChips = renderChips;
    renderChips = function () {
      var r = _renderChips.apply(this, arguments);
      try { syncBar(); } catch (e) {}
      return r;
    };
  }
  if (typeof renderSheet === "function") {
    var _renderSheet = renderSheet;
    renderSheet = function () {
      var r = _renderSheet.apply(this, arguments);
      try { syncBar(); } catch (e) {}
      return r;
    };
  }
  if (typeof drawPins === "function") {
    var _drawPins = drawPins;
    drawPins = function () {
      var r = _drawPins.apply(this, arguments);
      try { syncBar(); } catch (e) {}
      return r;
    };
  }

  /* ======================================================================
     ② 친절한 에러 카드 · 사진 검색 낱말 칩 동작
     ====================================================================== */
  /* 검색창 안내문 — 헤더가 좁아 v2에서는 짧은 문구를 언어별로 넣습니다 */
  var PH = { ko: "농장·산지·품종 검색", en: "Farm, origin, variety", ja: "農園・産地・品種" };
  function setInputHints() {
    var q = D.getElementById("q");
    if (!q) return;
    var l = lang();
    q.setAttribute("placeholder", PH[l] || PH.ko);
    q.setAttribute("aria-label", l === "en" ? "Search coffee" : l === "ja" ? "コーヒー検索" : "커피 검색");
  }
  setInputHints();

  /* 브랜드 워드마크 · 하단 탭바 이름 — 언어에 맞춰 (프로토타입은 라틴 소문자 워드마크) */
  var TAB = {
    ko: { map: "커피 지도", log: "내 커피 기록", qr: "카페 QR", farms: "농장 아카이브" },
    en: { map: "Coffee map", log: "My coffee log", qr: "Cafe QR", farms: "Farm archive" },
    ja: { map: "コーヒーマップ", log: "コーヒー記録", qr: "カフェQR", farms: "農園アーカイブ" }
  };
  function setBrandAndTabs() {
    var l = lang();
    var bt = D.querySelector(".brand-txt");
    if (bt) bt.textContent = l === "ko" ? "온커피로그" : "oncoffeelog";
    var tab = TAB[l] || TAB.ko;
    D.querySelectorAll("[data-v2tab]").forEach(function (a) {
      var s = a.querySelector("span");
      if (s && tab[a.getAttribute("data-v2tab")]) s.textContent = tab[a.getAttribute("data-v2tab")];
    });
  }
  setBrandAndTabs();

  D.addEventListener("click", function (e) {
    var b = e.target.closest("[data-v2act]");
    if (!b) return;
    var act = b.getAttribute("data-v2act");
    if (act === "reset") { e.preventDefault(); resetAll(); try { window.scrollTo({ top: 0, behavior: "auto" }); } catch (err) {} }
    else if (act === "farmreq") {
      e.preventDefault();
      var f = D.querySelector("[data-farmreq]");
      if (f) f.click();
    } else if (act === "ocr-again") {
      e.preventDefault();
      if (window.psOpenModal) psOpenModal();
    } else if (act === "manual") {
      e.preventDefault();
      if (window.psClose) psClose();
      if (window.psCloseModal) psCloseModal();
      if (window.qEl) { qEl.focus(); }
    } else if (act === "ocr-lib") {
      e.preventDefault();
      var inp = D.getElementById("psInpLib");
      if (window.psCloseModal) psCloseModal();
      if (inp) inp.click();
    }
  });

  /* 사진 검색 패널 — 낱말 칩 아래에 안내를 붙이고, 글자를 못 읽었을 때는
     영문/개발자 문구 대신 친절한 에러 카드를 넣습니다. */
  function decorateOcr() {
    var host = D.getElementById("psPanel");
    if (!host || typeof PV === "undefined") return;
    var kw = host.querySelector(".pskw");
    if (kw && !kw.querySelector(".ktip")) {
      var tip = D.createElement("span");
      tip.className = "ktip";
      tip.textContent = lang() === "en"
        ? "Tap a word to drop it, then search again with the rest."
        : lang() === "ja"
          ? "語をタップして外し、残りで再検索できます。"
          : "낱말을 눌러 빼고, 남은 글자로 다시 찾아보세요.";
      kw.appendChild(tip);
    }
    var failCard = PV.mode === "fail" && !PV.text;
    var old = host.querySelector(".v2err");
    if (failCard && !old) {
      var row = host.querySelector(".psrow");
      var wrap = D.createElement("div");
      wrap.innerHTML = (typeof errCard === "function") ? errCard("OCR_PARSE_FAILED") : "";
      var card = wrap.firstElementChild;
      if (card && row && row.parentNode) row.parentNode.insertBefore(card, row.nextSibling);
      var note = host.querySelector(".psnote");
      if (note) note.hidden = true;
      /* 카드 안에 같은 버튼이 있으므로 패널 아래 버튼 줄은 감춥니다 */
      host.querySelectorAll(".psacts").forEach(function (a) { a.style.display = "none"; });
      var pstext = host.querySelector(".pstext");
      if (pstext) pstext.style.display = "none";
      /* 상태 줄의 영문/기술 문구 대신 상황 설명을 씁니다 */
      if (card) {
        var lbl = host.querySelector("#psLabel");
        var pct = host.querySelector(".pct");
        if (lbl) {
          lbl.textContent = lang() === "en" ? "No readable text found"
            : lang() === "ja" ? "文字を読み取れませんでした" : "글자를 찾지 못했어요";
        }
        if (pct) pct.textContent = "";
      }
    } else if (!failCard && old) {
      old.remove();
      host.querySelectorAll(".psacts").forEach(function (a) { a.style.display = ""; });
    }
  }
  if (typeof psRender === "function") {
    var _psRender = psRender;
    psRender = function () {
      var r = _psRender.apply(this, arguments);
      try { decorateOcr(); } catch (e) {}
      return r;
    };
  }

  /* ======================================================================
     ③ 화면 확인용 데모 (?v2demo=ocr | ocrfail | empty)
     — 실제 카탈로그 데이터로 진짜 패널을 그립니다. 판단용 시안 확인에만 씁니다.
     ====================================================================== */
  function demo(kind) {
    if (kind === "empty") {
      if (typeof qEl === "undefined") return;
      state.query = "캐스카라 데 라스 누베스 그랑 리세르바";
      state.bean = null; state.place = null; state._back = null;
      state.results = [];
      if (window.qEl) qEl.value = state.query;
      renderSheet();
      return;
    }
    if (typeof PV === "undefined" || typeof psMount !== "function") return;
    PS_ON = true;
    PV.active = true;
    PV.job++;
    if (kind === "ocrfail") {
      PV.text = "";
      PV.cands = [];
      PV.candNote = "";
      PV.mode = "fail";
      PV.pct = 0;
      PV.label = "글자를 찾지 못했어요";
      psMount();
      psRender();
      return;
    }
    var text = [
      "PANAMA  ·  BOQUETE",
      "HACIENDA LA ESMERALDA",
      "GEISHA  WASHED",
      "SCA 92.5  ·  LOT 5WB",
      "ROASTED FOR ONCOFFEELOG"
    ].join("\n");
    PV.text = text;
    PV.mode = "ok";
    PV.pct = 1;
    PV.label = "글자를 읽었어요";
    PV.candNote = "";
    PV.cands = (typeof psFindMatches === "function") ? psFindMatches(text, 4) : [];
    if (PV.cands.length) PV.label = "글자를 읽었어요 · 후보 " + PV.cands.length + "개";
    psMount();
    psRender();
  }
  window.__v2demo = demo;

  var demoKind = null;
  try { demoKind = new URLSearchParams(location.search).get("v2demo"); } catch (e) {}
  if (demoKind) {
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (state.ready || tries > 60) {
        clearInterval(timer);
        try { demo(demoKind); } catch (e) {}
      }
    }, 150);
  }

  /* ======================================================================
     ④ farms.html — 농장 카드의 '가공' 값을 컬러 배지로 + 하단 탭바
     ====================================================================== */
  var PROC_ALIAS = [
    [/무산소|anaerob/i, "anaerobic"],
    [/인퓨즈드|공동\s*발효|infused|co-?ferment/i, "infused"],
    [/세미|웻\s*헐|wet\s*hull|semi/i, "semi"],
    [/디카페|decaf/i, "decaf"],
    [/허니|펄프드|pulped|honey/i, "honey"],
    [/내추럴|내츄럴|natural|건조/i, "natural"],
    [/워시드|워시|washed|수세/i, "washed"]
  ];
  function groupOf(word) {
    for (var i = 0; i < PROC_ALIAS.length; i++) if (PROC_ALIAS[i][0].test(word)) return PROC_ALIAS[i][1];
    return "other";
  }
  function procBadgeEl(word) {
    var s = D.createElement("span");
    s.className = "pbg pbg-" + groupOf(word);
    s.textContent = word;
    return s;
  }
  function paintFarmProcess() {
    D.querySelectorAll(".terra-dl div").forEach(function (row) {
      var dt = row.querySelector("dt");
      var dd = row.querySelector("dd");
      if (!dt || !dd || dd.dataset.pb) return;
      if (!/^(가공|주요 가공|Process|精製)$/.test(dt.textContent.trim())) return;
      /* 괄호 안 설명은 떼고, 가공 이름만 배지로. 설명문은 배지 뒤에 글자로 남깁니다 */
      var parts = dd.textContent.split(/\s*[·,/]\s*/)
        .map(function (w) { return w.replace(/\s*[\(（].*$/, "").trim(); })
        .filter(function (w) { return w.length; });
      if (!parts.length) return;
      dd.dataset.pb = "1";
      dd.textContent = "";
      var rest = [];
      parts.forEach(function (w) {
        if (groupOf(w) === "other") { rest.push(w); return; }
        dd.appendChild(procBadgeEl(w));
        dd.appendChild(D.createTextNode(" "));
      });
      if (rest.length) {
        var note = D.createElement("span");
        note.className = "proc-rest";
        note.textContent = rest.join(" · ");
        dd.appendChild(note);
      }
    });
  }
  if (D.querySelector(".terra-dl")) {
    if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", paintFarmProcess);
    else paintFarmProcess();
  }

  /* 농장 아카이브·다른 페이지도 같은 하단 탭바를 씁니다 (지도 페이지에는 이미 마크업이 있음) */
  function mountTabbar() {
    if (D.querySelector(".v2tabbar")) return;
    if (!D.querySelector(".topbar")) return;
    var here = (location.pathname.split("/").pop() || "index.html");
    var items = [
      { href: "./", label: "커피 지도", icon: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>', key: "index" },
      { href: "log.html", label: "내 커피 기록", icon: '<rect x="4" y="2" width="16" height="20" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M8.5 17h7"/>', key: "log" },
      { href: "qr.html", label: "카페 QR", icon: '<rect x="3" y="3" width="7" height="7" rx="1.2"/><rect x="14" y="3" width="7" height="7" rx="1.2"/><rect x="3" y="14" width="7" height="7" rx="1.2"/><path d="M14 14h3.2v3.2H14zM18.2 18.2H21M14 20.2h2"/>', key: "qr" },
      { href: "farms.html", label: "농장 아카이브", icon: '<path d="M3 20V9l9-5 9 5v11"/><path d="M3 20h18"/><path d="M9 20v-6h6v6"/>', key: "farms" }
    ];
    var nav = D.createElement("nav");
    nav.className = "v2tabbar";
    nav.setAttribute("aria-label", "주요 메뉴");
    nav.innerHTML = items.map(function (it) {
      var on = here.indexOf(it.key) === 0 && it.key !== "index";
      return '<a href="' + it.href + '" data-v2tab="' + it.key + '"' + (on ? ' class="on" aria-current="page"' : "") + ">" +
        '<svg viewBox="0 0 24 24" aria-hidden="true">' + it.icon + "</svg><span>" + it.label + "</span></a>";
    }).join("");
    D.body.appendChild(nav);
    try { setBrandAndTabs(); } catch (e) {}
  }
  if (D.querySelector(".topbar")) {
    if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", mountTabbar);
    else mountTabbar();
  }

  /* 부팅이 끝난 뒤 한 번 더 맞춰 둡니다 (카탈로그 로드가 늦는 경우) */
  var n = 0;
  var boot = setInterval(function () {
    n++;
    if ((typeof state !== "undefined" && state.ready) || n > 40) {
      clearInterval(boot);
      try { syncBar(); } catch (e) {}
    }
  }, 200);

  /* 언어가 바뀌면 레이더 독 문구·상세 12개월 바도 함께 바뀝니다 */
  D.addEventListener("ci:lang", function () {
    try { setInputHints(); setBrandAndTabs(); syncBar(); decorateOcr(); } catch (e) {}
    try { renderDock(); } catch (e) {}
    try { if (state.place) { renderSheet(); } } catch (e) {}
  });

  /* ======================================================================
     ⑤ 수확 레이더 (Harvest Radar)
     — harvestRadarConfig 의 핀 컬러 5종 · 배치 규칙 · KO/EN/JA 문구를 그대로 씁니다.
     — 지도 아래 일반 플렉스 흐름의 접이식 독 + 지도 핀 상태색 + 상세 12개월 바.
     ====================================================================== */
  var HRC = {"colors":{"mainHarvest":{"dot":"#D64045","bg":"#FDECEC","text":"#A61E22"},"secondaryHarvest":{"dot":"#2E8B57","bg":"#E9F6EF","text":"#1E663E"},"koreaNewCrop":{"dot":"#E08E26","bg":"#FEF4E4","text":"#9C5B0A"},"upcoming":{"dot":"#1D7A85","bg":"#E7F5F7","text":"#125860"},"offSeason":{"dot":"#C7CCC8","bg":"#F2F4F2","text":"#6B726D"}},"layout":{"shell":"100dvh flex-column (지도 겹침·하단 빈 여백 방지)","radarDockPlacement":"지도 하단 일반 플렉스 흐름 + 접기/펼치기 지원","touchPinHitRadiusPx":20,"dragVsTapThresholdPx":10,"foldAndMobileSafeArea":"env(safe-area-inset-bottom) 적용"},"i18n":{"ko":{"toggleOn":"수확 레이더 ON","toggleOff":"수확 레이더 OFF","modeHarvest":"체리 수확","modeNewCrop":"한국 제철","modeUpcoming":"뉴크롭 예고","timelapsePlay":"1년 타임랩스","timelapseStop":"정지","collapse":"접기","expand":"펼치기","zoomAll":"전체","zoomLatam":"중남미","zoomAfrica":"아프리카","zoomAsiaOceania":"아시아·호주","legendMain":"주 수확기","legendSecondary":"미타카(2차)","legendNewCrop":"한국 제철 입고","legendUpcoming":"입고 예고","legendOffSeason":"비수기","timelineTitle":"12개월 수확 · 한국 뉴크롭 캘린더","upcomingNotice":"{month}월 수확 체리는 건조·선적을 거쳐 {arrivalMonths} 한국 카페에 뉴크롭으로 입고됩니다."},"en":{"toggleOn":"Harvest Radar ON","toggleOff":"Harvest Radar OFF","modeHarvest":"Harvesting","modeNewCrop":"Fresh Arrivals","modeUpcoming":"Upcoming","timelapsePlay":"1-Yr Timelapse","timelapseStop":"Stop","collapse":"Hide","expand":"Expand","zoomAll":"World","zoomLatam":"LatAm","zoomAfrica":"Africa","zoomAsiaOceania":"Asia·AU","legendMain":"Main Harvest","legendSecondary":"Mitaca (2nd)","legendNewCrop":"Fresh Arrival","legendUpcoming":"Upcoming","legendOffSeason":"Off-season","timelineTitle":"12-Month Harvest & New Crop Calendar","upcomingNotice":"Cherries harvested in {month} typically arrive in Korea as new crop around {arrivalMonths}."},"ja":{"toggleOn":"収穫レーダー ON","toggleOff":"収穫レーダー OFF","modeHarvest":"チェリー収穫","modeNewCrop":"旬のニュークロップ","modeUpcoming":"入荷予告","timelapsePlay":"1年タイムラプス","timelapseStop":"停止","collapse":"閉じる","expand":"開く","zoomAll":"全体","zoomLatam":"中南米","zoomAfrica":"アフリカ","zoomAsiaOceania":"アジア・豪","legendMain":"メイン収穫","legendSecondary":"ミタカ(2次)","legendNewCrop":"旬の入荷期","legendUpcoming":"入荷予告","legendOffSeason":"オフシーズン","timelineTitle":"12か月 収穫・ニュークロップカレンダー","upcomingNotice":"{month}月収穫のチェリーは乾燥・船積みを経て{arrivalMonths}頃にニュークロップとして入荷します。"}}};

  /* harvestRadarConfig 에 없는 라벨(월 이름·개수 문구·배지·행 이름)은
     사용자가 보낸 「커피벨트 지도 & 수확 레이더」 시안의 문구를 그대로 옮겼습니다. */
  var HX = {
    ko: {
      months: ["1월", "2월", "3월", "4월", "5월", "6월", "7월", "8월", "9월", "10월", "11월", "12월"],
      hemi: { n: "북반구 수확 피크", s: "남반구 수확 피크", m: "교차 수확 시즌" },
      cnt: {
        harvest: "수확 중 {t}곳 · 주 수확 {m} / 미타카 {s}", short: "수확 중 {t}곳",
        kr: "한국 제철 뉴크롭 {t}곳", krShort: "한국 제철 {t}곳",
        up: "입고 예고 {t}곳 ({mo} 수확)", upShort: "입고 예고 {t}곳"
      },
      badge: { main: "주 수확기", sec: "미타카(2차)", kr: "한국 제철 입고", up: "{mn}월 수확 예고", off: "비수기" },
      rowMain: "주 수확기", rowSec: "미타카(2차)", rowKr: "한국 뉴크롭",
      noneSec: "미타카 수확기 없음",
      upPrefix: "{mo} 수확 → {a1}~{a2} 한국 입고 예정",
      upNone: "이번 달 수확 중인 곳이 없습니다",
      tapped: "칸을 눌러 그 달 기준으로 지도를 바꿀 수 있어요",
      live: "수확 레이더"
    },
    en: {
      months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      hemi: { n: "Northern Peak", s: "Southern Peak", m: "Cross Season" },
      cnt: {
        harvest: "{t} harvesting · main {m} / mitaca {s}", short: "{t} harvesting",
        kr: "{t} origins in KR season", krShort: "{t} in KR season",
        up: "{t} upcoming ({mo} harvest)", upShort: "{t} upcoming"
      },
      badge: { main: "Main harvest", sec: "Mitaca (2nd)", kr: "Arriving in Korea", up: "Harvest from {mn}", off: "Off-season" },
      rowMain: "Main harvest", rowSec: "Mitaca (2nd)", rowKr: "KR new crop",
      noneSec: "No mitaca crop",
      upPrefix: "{mo} harvest → arrives in Korea around {a1}~{a2}",
      upNone: "Nothing is being harvested this month",
      tapped: "Tap a month to change the map to that month",
      live: "Harvest Radar"
    },
    ja: {
      months: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
      hemi: { n: "北半球ピーク", s: "南半球ピーク", m: "切替シーズン" },
      cnt: {
        harvest: "収穫中 {t}件 · 主 {m} / 2次 {s}", short: "収穫中 {t}件",
        kr: "旬のニュークロップ {t}件", krShort: "旬の入荷 {t}件",
        up: "入荷予告 {t}件 ({mo}収穫)", upShort: "入荷予告 {t}件"
      },
      badge: { main: "主収穫期", sec: "ミタカ(2次)", kr: "旬の入荷期", up: "{mn}月収穫予定", off: "オフ期" },
      rowMain: "主収穫期", rowSec: "ミタカ(2次)", rowKr: "旬のニュークロップ",
      noneSec: "ミタカ収穫なし",
      upPrefix: "{mo}収穫 → {a1}〜{a2} 入荷予定",
      upNone: "今月収穫中の産地はありません",
      tapped: "月をタップするとその月の地図に切り替わります",
      live: "収穫レーダー"
    }
  };

  var HR = {
    on: true,
    month: new Date().getMonth() + 1,
    mode: "harvest",
    collapsed: false,   /* 기본 펼침 (2026-12-09 사용자 요청) */
    timer: null
  };

  function hx() { return HX[lang()] || HX.ko; }
  function hc() { return HRC.i18n[lang()] || HRC.i18n.ko; }
  function fmt(s, vars) {
    return String(s).replace(/\{(\w+)\}/g, function (_, k) {
      return vars && vars[k] !== undefined ? vars[k] : "{" + k + "}";
    });
  }
  function wrapMonth(m) { return ((m - 1) % 12) + 1; }
  function hsOf(p) { return (p && p.harvestSchedule) || null; }

  /* 레이더가 켜졌을 때 그 달·모드 기준 핀 상태 */
  function radarStatus(p) {
    if (!HR.on) return null;
    var s = hsOf(p);
    var C = HRC.colors;
    if (!s) return { kind: "off", active: false, color: C.offSeason.dot };
    var m = HR.month;
    var inM = s.main.indexOf(m) >= 0, inS = s.secondary.indexOf(m) >= 0, inK = s.koreaNewCrop.indexOf(m) >= 0;
    if (HR.mode === "newcrop") {
      return inK ? { kind: "kr", active: true, color: C.koreaNewCrop.dot }
                 : { kind: "off", active: false, color: C.offSeason.dot };
    }
    if (HR.mode === "upcoming") {
      return (inM || inS) ? { kind: "up", active: true, color: C.upcoming.dot }
                          : { kind: "off", active: false, color: C.offSeason.dot };
    }
    if (inM) return { kind: "main", active: true, color: C.mainHarvest.dot };
    if (inS) return { kind: "sec", active: true, color: C.secondaryHarvest.dot };
    return { kind: "off", active: false, color: C.offSeason.dot };
  }

  /* 상세 카드 배지용 — 모드와 상관없이 그 달의 실제 상태 */
  function rawStatus(p, m) {
    var s = hsOf(p);
    if (!s) return { kind: "off" };
    if (s.main.indexOf(m) >= 0) return { kind: "main" };
    if (s.secondary.indexOf(m) >= 0) return { kind: "sec" };
    if (s.koreaNewCrop.indexOf(m) >= 0) return { kind: "kr" };
    for (var i = 1; i <= 3; i++) {
      var mm = wrapMonth(m + i);
      if (s.main.indexOf(mm) >= 0 || s.secondary.indexOf(mm) >= 0) return { kind: "up", next: mm };
    }
    return { kind: "off" };
  }

  /* 지도에 지금 보이는 곳 기준 집계 */
  function radarCounts() {
    var out = { main: 0, sec: 0, harvest: 0, kr: 0, total: 0 };
    var items = [];
    try { items = visibleItems() || []; } catch (e) { items = []; }
    var m = HR.month;
    for (var i = 0; i < items.length; i++) {
      var s = hsOf(items[i].place);
      if (!s) continue;
      var inM = s.main.indexOf(m) >= 0, inS = s.secondary.indexOf(m) >= 0;
      if (inM) out.main++;
      else if (inS) out.sec++;
      if (s.koreaNewCrop.indexOf(m) >= 0) out.kr++;
    }
    out.harvest = out.main + out.sec;
    out.total = items.length;
    return out;
  }

  var hd = {
    dock: $("#radarDock"), toggle: $("#rdToggle"), toggleLabel: $("#rdToggleLabel"),
    month: $("#rdMonth"), season: $("#rdSeason"), count: $("#rdCount"),
    play: $("#rdPlay"), playIc: $("#rdPlayIc"), playTx: $("#rdPlayTx"),
    fold: $("#rdFold"), foldAr: $("#rdFoldAr"), foldTx: $("#rdFoldTx"),
    body: $("#rdBody"), modes: $("#rdModes"), months: $("#rdMonths"),
    legend: $("#rdLegend"), up: $("#rdUp"), zoom: $("#rdZoom")
  };

  var LEGEND = [["mainHarvest", "legendMain"], ["secondaryHarvest", "legendSecondary"], ["koreaNewCrop", "legendNewCrop"], ["upcoming", "legendUpcoming"], ["offSeason", "legendOffSeason"]];

  function renderDock() {
    if (!hd.dock) return;
    var C = hc(), X = hx(), m = HR.month;
    var narrow = window.innerWidth < 430;
    hd.dock.classList.toggle("is-off", !HR.on);
    hd.toggle.setAttribute("aria-pressed", HR.on ? "true" : "false");
    hd.toggle.setAttribute("aria-label", HR.on ? C.toggleOn : C.toggleOff);
    hd.toggleLabel.textContent = HR.on
      ? (narrow ? (lang() === "en" ? "Radar ON" : lang() === "ja" ? "レーダー ON" : "레이더 ON") : C.toggleOn)
      : (narrow ? (lang() === "en" ? "Radar OFF" : lang() === "ja" ? "レーダー OFF" : "레이더 OFF") : C.toggleOff);
    hd.month.textContent = X.months[m - 1];
    hd.season.textContent = [11, 12, 1, 2, 3].indexOf(m) >= 0 ? X.hemi.n
      : ([5, 6, 7, 8, 9].indexOf(m) >= 0 ? X.hemi.s : X.hemi.m);

    /* 접힌 한 줄 — 지금 몇 곳이 수확 중인지 바로 보이게 */
    var n = radarCounts();
    var txt;
    if (HR.mode === "harvest") txt = fmt(narrow ? X.cnt.short : X.cnt.harvest, { t: n.harvest, m: n.main, s: n.sec });
    else if (HR.mode === "newcrop") txt = fmt(narrow ? X.cnt.krShort : X.cnt.kr, { t: n.kr });
    else txt = fmt(narrow ? X.cnt.upShort : X.cnt.up, { t: n.harvest, mo: X.months[m - 1] });
    hd.count.textContent = txt;
    hd.count.title = fmt(X.cnt.harvest, { t: n.harvest, m: n.main, s: n.sec });

    /* 펼치기·접기 */
    var open = !HR.collapsed && HR.on;
    hd.body.hidden = !open;
    hd.fold.setAttribute("aria-expanded", open ? "true" : "false");
    hd.foldTx.textContent = HR.on ? (open ? C.collapse : C.expand) : C.expand;
    hd.foldAr.textContent = open ? "▾" : "▴";

    /* 타임랩스 */
    var playing = HR.timer !== null;
    hd.play.setAttribute("aria-pressed", playing ? "true" : "false");
    hd.playIc.textContent = playing ? "⏸" : "▶";
    hd.playTx.textContent = playing ? C.timelapseStop : C.timelapsePlay;

    /* 모드 3개 */
    var modeTxt = { harvest: C.modeHarvest, newcrop: C.modeNewCrop, upcoming: C.modeUpcoming };
    Array.prototype.forEach.call(hd.modes.querySelectorAll("[data-mode]"), function (b) {
      var k = b.getAttribute("data-mode"), on = k === HR.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
      var t = b.querySelector(".tx");
      if (t && modeTxt[k]) t.textContent = modeTxt[k];
    });

    /* 12개월 */
    var pills = "";
    for (var i = 1; i <= 12; i++) {
      var on2 = i === m;
      var lab = lang() === "en" ? String(i) : i + (lang() === "ja" ? "月" : "월");
      pills += '<button type="button" class="rdm' + (on2 ? " on" : "") + '" data-hm="' + i + '"' +
        ' aria-pressed="' + (on2 ? "true" : "false") + '" aria-label="' + lab + '">' + (lang() === "en" ? i : i) + "</button>";
    }
    hd.months.innerHTML = pills;

    /* 지역 바로가기 — config 의 zoomAll/zoomLatam/zoomAfrica/zoomAsiaOceania 문구 */
    if (hd.zoom) {
      var zl = hd.zoom.querySelector(".zl");
      if (zl) zl.textContent = lang() === "en" ? "Region" : lang() === "ja" ? "地域" : "지역";
      var zlab = { all: C.zoomAll, latam: C.zoomLatam, africa: C.zoomAfrica, asia: C.zoomAsiaOceania };
      Array.prototype.forEach.call(hd.zoom.querySelectorAll("[data-zoom]"), function (b) {
        var k = b.getAttribute("data-zoom");
        if (zlab[k]) b.textContent = zlab[k];
      });
    }

    /* 범례 */
    hd.legend.innerHTML = LEGEND.map(function (pair) {
      return '<span class="li"><span class="ld" style="background:' + HRC.colors[pair[0]].dot + '"></span>' + C[pair[1]] + "</span>";
    }).join("");

    /* 뉴크롭 예고 — 지금 수확 중인 곳이 몇 달 뒤 한국에 들어옵니다 */
    if (HR.mode === "upcoming" && open) {
      var a1 = X.months[wrapMonth(m + 3) - 1], a2 = X.months[wrapMonth(m + 4) - 1];
      var up = [];
      try {
        visibleItems().forEach(function (it) {
          var s = hsOf(it.place);
          if (s && (s.main.indexOf(m) >= 0 || s.secondary.indexOf(m) >= 0)) up.push(it.place);
        });
      } catch (e) {}
      hd.up.hidden = false;
      hd.up.innerHTML = '<b>' + escapeText(fmt(X.upPrefix, { mo: X.months[m - 1], a1: a1, a2: a2 })) + "</b>" +
        (up.length
          ? up.slice(0, 8).map(function (p) {
              return '<button type="button" class="upc" data-open-place="' + escapeAttr(p.id) + '">' + escapeText(p.name) + "</button>";
            }).join("") + (up.length > 8 ? '<span class="upmore">+' + (up.length - 8) + "</span>" : "")
          : '<span class="upnone">' + escapeText(X.upNone) + "</span>");
    } else {
      hd.up.hidden = true;
      hd.up.innerHTML = "";
    }

    /* 독의 실제 높이를 변수로 — 데스크톱 상세 패널이 독을 덮지 않게 (v2-preview.css) */
    try { D.documentElement.style.setProperty("--rd-h", (hd.dock.offsetHeight || 39) + "px"); } catch (e) {}
  }
  window.__v2radarRender = renderDock;

  /* 지도 핀 — 레이더가 켜져 있으면 상태색, 아니면 기존 가공방식 색 그대로 */
  if (typeof pinIcon === "function") {
    var _pinIcon = pinIcon;
    pinIcon = function (item) {
      var st = radarStatus(item && item.place);
      if (!st) return _pinIcon.apply(this, arguments);
      var t = item.tier;
      var cls = ["coffee-pin"];
      if (t === "farm") cls.push("farm");
      if (t === "country") cls.push("country");
      if (state.place && state.place.id === item.id) cls.push("sel");
      var label = item.count > 999 ? "999" : (item.count ? String(item.count) : (item.place && item.place.auctionCount ? "🏆" : ""));
      if (!label) cls.push("nodata");
      if (label.length >= 3) cls.push("n3");
      cls.push(st.active ? "h-active" : "h-dim", "h-" + st.kind);
      var size = !label ? 11 : (t === "farm" ? 24 : (t === "country" ? 20 : 22));
      return L.divIcon({
        className: "pin-wrap",
        html: '<div class="' + cls.join(" ") + '" style="--pin-color:' + st.color + ";--hr-pin:" + st.color + '"><i>' + esc(label) + "</i></div>",
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
      });
    };
  }

  /* 세계 지도(줌 2~7)에서는 핀이 클러스터로 묶입니다.
     레이더가 켜져 있으면 클러스터도 그 안에서 가장 많은 수확 상태의 색으로 칠해,
     지도를 확대하지 않아도 어느 벨트가 지금 수확 중인지 보이게 합니다. */
  var markerPlace = new WeakMap();
  var _clusterIcon = null;
  try { _clusterIcon = clusterLayer && clusterLayer.options && clusterLayer.options.iconCreateFunction; } catch (e) {}

  function clusterStatus(cluster) {
    var n = { main: 0, sec: 0, kr: 0, up: 0, off: 0 }, any = 0;
    cluster.getAllChildMarkers().forEach(function (m) {
      var p = markerPlace.get(m);
      var st = p ? radarStatus(p) : null;
      if (!st) return;
      any++;
      n[st.kind] = (n[st.kind] || 0) + 1;
    });
    return any ? n : null;
  }
  var KIND_COLOR = { main: "mainHarvest", sec: "secondaryHarvest", kr: "koreaNewCrop", up: "upcoming", off: "offSeason" };

  /* 클러스터를 상태 구성 비율의 도넛으로 — 확대하지 않아도 그 지역이
     지금 수확 중인지(주 수확/미타카/한국 제철), 비수기인지 한눈에 보입니다. */
  function clusterIconRadar(cluster) {
    var n = clusterStatus(cluster);
    if (!n) return _clusterIcon ? _clusterIcon(cluster) : null;
    var totalPlaces = n.main + n.sec + n.kr + n.up + n.off;
    var total = cluster.getAllChildMarkers().reduce(function (sum, m) { return sum + (m.options.beanCount || 0); }, 0);
    if (!total) total = cluster.getChildCount();
    var size = Math.min(54, 34 + Math.round(Math.log10(Math.max(total, 1)) * 9));
    var txt = total >= 1000 ? Math.round(total / 100) / 10 + "k" : total;
    var order = ["main", "sec", "kr", "up", "off"], acc = 0, stops = [], kinds = [];
    order.forEach(function (k) {
      if (!n[k]) return;
      var from = (acc / totalPlaces) * 100;
      acc += n[k];
      var to = (acc / totalPlaces) * 100;
      stops.push(HRC.colors[KIND_COLOR[k]].dot + " " + from.toFixed(1) + "% " + (k === "off" && acc === totalPlaces ? 100 : to.toFixed(1)) + "%");
      kinds.push(k);
    });
    var single = kinds.length === 1;
    var bg = single ? "background:" + HRC.colors[KIND_COLOR[kinds[0]]].dot + ";" : "background:conic-gradient(" + stops.join(",") + ");";
    return L.divIcon({
      html: '<div class="cluster hrc' + (single ? " hrc-solid hrc-" + kinds[0] : " hrc-pie") + '" style="width:' + size + 'px;height:' + size + 'px;' + bg + '"><span>' + txt + "</span></div>",
      className: "cluster-wrap",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    });
  }

  function syncClusterIcon() {
    try {
      if (!clusterLayer || !clusterLayer.options) return;
      clusterLayer.options.iconCreateFunction = HR.on ? clusterIconRadar : _clusterIcon;
      clusterLayer.refreshClusters();
    } catch (e) {}
  }

  if (typeof drawPins === "function") {
    var _drawPinsRadar = drawPins;
    drawPins = function () {
      var r = _drawPinsRadar.apply(this, arguments);
      try {
        markerPlace = new WeakMap();
        markers.forEach(function (m, id) {
          var p = placeById.get(id);
          if (p) markerPlace.set(m, p);
        });
        syncClusterIcon();
      } catch (e) {}
      return r;
    };
  }

  /* 상세 카드용 12개월 바 — main · secondary · koreaNewCrop 을 한눈에 */
  function htlHTML(p0) {
    var p = (typeof placeView === "function") ? placeView(p0) : p0;
    var s = hsOf(p);
    if (!s) return "";
    var C = hc(), X = hx(), m = HR.month;
    var rs = rawStatus(p, m);
    var pillTxt = fmt(X.badge[rs.kind] || "", { mn: rs.next ? (lang() === "en" ? X.months[rs.next - 1] : rs.next) : "" });
    var rows = [
      ["rowMain", "mainHarvest", s.main, "on-main"],
      ["rowSec", "secondaryHarvest", s.secondary, "on-sec"],
      ["rowKr", "koreaNewCrop", s.koreaNewCrop, "on-kr"]
    ];
    var head = '<span class="htl-sp" aria-hidden="true"></span>';
    for (var i = 1; i <= 12; i++) {
      head += '<button type="button" class="htl-m' + (i === m ? " cur" : "") + '" data-hm="' + i + '"' +
        ' aria-label="' + X.months[i - 1] + '">' + (lang() === "en" ? X.months[i - 1].charAt(0) : i) + "</button>";
    }
    var body = rows.map(function (r) {
      var cells = "";
      for (var i = 1; i <= 12; i++) {
        var on = r[2].indexOf(i) >= 0;
        cells += '<span class="htl-cell' + (on ? " " + r[3] : "") + (i === m ? " cur" : "") + '"></span>';
      }
      return '<span class="htl-lb"><i style="background:' + HRC.colors[r[1]].dot + '"></i>' + X[r[0]] + "</span>" + cells;
    }).join("");
    var legend = '<div class="htl-legend">' + [
      ["mainHarvest", C.legendMain], ["secondaryHarvest", C.legendSecondary], ["koreaNewCrop", C.legendNewCrop]
    ].map(function (x) {
      return "<span><b style=\"background:" + HRC.colors[x[0]].dot + "\"></b>" + x[1] + "</span>";
    }).join("") + "</div>";
    /* 건조·선적을 거쳐 한국에 들어오는 시점 안내 (패치 문구 그대로) */
    var foot = "";
    if (s.main.length && s.koreaNewCrop.length) {
      var hm = s.main.indexOf(m) >= 0 ? m : s.main[0];
      var arr = s.koreaNewCrop.map(function (x) { return X.months[x - 1]; }).join(lang() === "en" ? ", " : "·");
      var moTxt = lang() === "en" ? X.months[hm - 1] : hm;
      foot = '<p class="htl-foot">' + escapeText(fmt(C.upcomingNotice, { month: moTxt, arrivalMonths: arr })) + "</p>";
    }
    return '<div class="htl" data-hplace="' + escapeAttr(p.id) + '">' +
      '<div class="htl-head"><span class="htl-title">' + escapeText(C.timelineTitle) + "</span>" +
      '<span class="htl-pill k-' + rs.kind + '">' + escapeText(pillTxt) + "</span></div>" +
      '<div class="htl-grid">' + head + body + "</div>" + legend + foot +
      '<span class="htl-hint">' + escapeText(X.tapped) + "</span></div>";
  }
  window.__v2harvestBar = htlHTML;

  if (typeof cardForPlace === "function") {
    var _cardForPlace = cardForPlace;
    cardForPlace = function (p0) {
      var html = _cardForPlace.apply(this, arguments);
      try {
        var block = htlHTML(p0);
        if (block) html = html.replace('<dl class="stats">', block + '<dl class="stats">');
      } catch (e) {}
      return html;
    };
  }

  function refreshTimeline() {
    var host = sheetEl.querySelector(".htl");
    if (!host || !state.place) return;
    var html = "";
    try { html = htlHTML(state.place); } catch (e) {}
    if (!html) return;
    var tmp = D.createElement("div");
    tmp.innerHTML = html;
    if (tmp.firstElementChild) host.parentNode.replaceChild(tmp.firstElementChild, host);
  }

  function setMonth(m) {
    m = Math.min(12, Math.max(1, Math.round(m || 1)));
    if (m === HR.month) return;
    HR.month = m;
    stopTimelapse();
    renderDock();
    try { drawPins(); } catch (e) {}
    refreshTimeline();
  }

  function setMode(k) {
    if (!k || k === HR.mode) return;
    HR.mode = k;
    stopTimelapse();
    renderDock();
    try { drawPins(); } catch (e) {}
  }

  function toggleRadar() {
    HR.on = !HR.on;
    if (!HR.on) stopTimelapse();
    renderDock();
    try { drawPins(); } catch (e) {}
  }

  function setCollapsed(v) {
    HR.collapsed = !!v;
    if (HR.collapsed) stopTimelapse();
    renderDock();
  }

  function stopTimelapse() {
    if (HR.timer) { clearInterval(HR.timer); HR.timer = null; }
    if (hd.play) {
      hd.play.setAttribute("aria-pressed", "false");
      hd.playIc.textContent = "▶";
      if (hd.playTx) hd.playTx.textContent = hc().timelapsePlay;
    }
  }
  function toggleTimelapse() {
    if (HR.timer) { stopTimelapse(); renderDock(); return; }
    if (!HR.on) { HR.on = true; }
    setCollapsed(false);
    HR.timer = setInterval(function () {
      HR.month = HR.month % 12 + 1;
      renderDock();
      try { drawPins(); } catch (e) {}
    }, 1400);
    renderDock();
  }

  /* 지역 바로가기 — 넓은 화면에서만 보입니다 */
  var HBOUNDS = {
    all: [[-42, -172], [46, 179]],
    latam: [[-26, -86], [24, -58]],
    africa: [[-36, -20], [24, 52]],
    asia: [[-46, 60], [46, 180]]
  };
  function zoomRegion(k) {
    var b = HBOUNDS[k];
    if (!b) return;
    try { map.flyToBounds(b, { duration: 0.7, maxZoom: k === "all" ? 3 : 5 }); } catch (e) {}
    if (hd.zoom) Array.prototype.forEach.call(hd.zoom.querySelectorAll("[data-zoom]"), function (btn) {
      btn.classList.toggle("on", btn.getAttribute("data-zoom") === k);
    });
  }

  if (hd.dock) {
    hd.toggle.addEventListener("click", toggleRadar);
    hd.fold.addEventListener("click", function () { setCollapsed(!HR.collapsed); });
    hd.play.addEventListener("click", toggleTimelapse);
    hd.modes.addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (b) setMode(b.getAttribute("data-mode"));
    });
    hd.months.addEventListener("click", function (e) {
      var b = e.target.closest("[data-hm]");
      if (b) setMonth(+b.getAttribute("data-hm"));
    });
    if (hd.zoom) hd.zoom.addEventListener("click", function (e) {
      var b = e.target.closest("[data-zoom]");
      if (b) zoomRegion(b.getAttribute("data-zoom"));
    });
    hd.up.addEventListener("click", function (e) {
      var b = e.target.closest("[data-open-place]");
      if (!b) return;
      var p = placeById.get(b.getAttribute("data-open-place"));
      if (p && typeof selectPlace === "function") selectPlace(p);
    });
  }

  /* 상세 카드의 12개월 바 — 월 칸을 누르면 그 달 기준으로 지도·독이 함께 바뀝니다 */
  D.addEventListener("click", function (e) {
    var b = e.target.closest(".htl [data-hm]");
    if (!b) return;
    e.preventDefault();
    setMonth(+b.getAttribute("data-hm"));
  });

  /* 필터·검색으로 지도에 보이는 곳이 바뀌면 독의 숫자도 같이 맞춥니다 */
  if (typeof syncBar === "function") {
    var _syncBar = syncBar;
    syncBar = function () {
      var r = _syncBar.apply(this, arguments);
      try { renderDock(); } catch (e) {}
      return r;
    };
  }

  /* 상세를 열면 지도가 좁아지므로 독은 접어 둡니다 (카드 쪽으로 시선이 가게) */
  var _lastSel = false;
  function watchSelection() {
    var sel = appEl.classList.contains("has-sel");
    if (sel !== _lastSel) {
      _lastSel = sel;
      if (sel && !HR.collapsed) setCollapsed(true);
    }
  }
  if (typeof renderSheet === "function") {
    var _renderSheet2 = renderSheet;
    renderSheet = function () {
      var r = _renderSheet2.apply(this, arguments);
      try { watchSelection(); renderDock(); } catch (e) {}
      return r;
    };
  }

  var _rz = 0;
  window.addEventListener("resize", function () {
    clearTimeout(_rz);
    _rz = setTimeout(function () { try { renderDock(); } catch (e) {} }, 180);
  }, { passive: true });

  /* 첫 그리기 — 카탈로그가 늦게 와도 한 번 더 맞춥니다 */
  renderDock();
  var hrTries = 0;
  var hrBoot = setInterval(function () {
    hrTries++;
    if ((typeof state !== "undefined" && state.ready) || hrTries > 40) {
      clearInterval(hrBoot);
      try { renderDock(); } catch (e) {}
    }
  }, 200);
})();
