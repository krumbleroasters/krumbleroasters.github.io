/* passport-card.js — 커피 패스포트 (Coffee Passport) 9:16 카드
 * 내 커피 기록(log.html)의 localStorage 기록을 여권 도장 카드로 그립니다.
 * · 카드 1080×1920은 Canvas 한 곳에서만 그립니다(미리보기 = 저장 PNG, 폰트·도장 안 깨짐)
 * · 도장은 SVG 문자열(stampSVG)로도 만들 수 있어, 획득 애니메이션 오버레이에 같은 모양을 씁니다
 * · 이미지 에셋 0개: 지도(passport-map-data.js 좌표) · 도장(Path2D) · 글자 모두 코드로 그립니다
 */
(function () {
  "use strict";

  var W = 1080, H = 1920;
  var M = 96;                       // 카드 안쪽 여백
  var C = {
    paper: "#F5F4F0",
    paperDim: "#EFEDE7",
    hair: "#D8D6D0",
    hairSoft: "#E4E2DC",
    ink: "#1E201D",
    inkSoft: "#6E6C66",
    inkFaint: "#A7A49C",
    green: "#163820",
    greenMid: "#4A7C59",
    greenSoft: "#A7C4B5",
    landOff: "#E5E5E3",
    landFill: "#E8E6E0",
    landEdge: "#D7D4CC",
    edgeHi: "#C9C6BE"
  };
  var INK = {
    washed: "#2F5D7C", natural: "#B84B2A", honey: "#B97D1E",
    special: "#6B3459", other: "#163820"
  };
  var MONO = '"SF Mono", SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace';
  var SANS = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Pretendard Variable", Pretendard, "Noto Sans KR", system-ui, sans-serif';
  var STAMP_FONT = MONO + ', "Pretendard Variable", Pretendard, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

  var SHAPES = ["ring", "oval", "rect", "hex", "doubleRing"];
  var PROC_EN = {
    washed: "WASHED", natural: "NATURAL", honey: "HONEY", anaerobic: "ANAEROBIC",
    decaf: "DECAF", infused: "INFUSED", semi: "SEMI-WASHED", other: "OTHER"
  };
  var SHAPE_KO = { ring: "원형", oval: "타원", rect: "사각", hex: "육각", doubleRing: "이중 테두리" };

  /* ---------- 화면 언어 (KO · EN · JA) ----------
     카드의 여권 표기(ONCOFFEELOG · COFFEE PASSPORT · MRZ)는 그대로 두고,
     화면에 뜨는 도움말·토스트·빈 카드 안내만 고른 언어로 씁니다. */
  function uiLang() {
    return (window.CI && window.CI.i18n && window.CI.i18n.lang)
      || (document.documentElement && document.documentElement.getAttribute
        && document.documentElement.getAttribute("data-lang")) || "ko";
  }
  var SAY = {
    emptyLine1: { ko: "마신 커피를 기록하면", en: "Log the coffee you drink", ja: "飲んだコーヒーを記録すると" },
    emptyLine2: { ko: "이 자리에 도장이 찍힙니다", en: "and a stamp lands here", ja: "ここにスタンプが押されます" },
    saved: { ko: "저장했어요", en: "Saved", ja: "保存しました" },
    saveToast: { ko: "패스포트 카드를 저장했어요 · 1080×1920 PNG", en: "Passport card saved · 1080×1920 PNG", ja: "パスポートカードを保存しました · 1080×1920 PNG" },
    saveFail: { ko: "카드를 저장하지 못했어요", en: "Couldn't save the card", ja: "カードを保存できませんでした" },
    needRecord: { ko: "먼저 커피를 기록해 주세요", en: "Log a coffee first", ja: "先にコーヒーを記録してください" },
    stamped: { ko: "도장을 찍었어요", en: "Stamp added", ja: "スタンプを押しました" },
    all: { ko: "전체", en: "All", ja: "すべて" }
  };
  function say(key) {
    var row = SAY[key];
    if (!row) return "";
    return row[uiLang()] || row.ko;
  }

  /* ---------- 작은 도구들 ---------- */
  function hash32(s) {
    var h = 2166136261, i;
    s = String(s || "");
    for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function rgba(hex, a) {
    var h = hex.replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }
  function num(v) { return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

  var measureCanvas = null;
  function mctx() {
    if (!measureCanvas) { measureCanvas = document.createElement("canvas"); measureCanvas.width = measureCanvas.height = 8; }
    return measureCanvas.getContext("2d");
  }
  function fontStr(size, weight, fam) { return (weight || 700) + " " + size + "px " + (fam || MONO); }
  function textW(text, size, weight, fam, tracking) {
    var c = mctx();
    c.font = fontStr(size, weight, fam);
    var base = c.measureText(text).width;
    return base + (tracking || 0) * Math.max(0, String(text).length - 1);
  }
  /* 글자가 기준선 위로 올라가는 높이 — 한글은 라틴 대문자(0.72em)보다 조금 높습니다 */
  function textAscent(text, size, weight, fam) {
    var c = mctx();
    c.font = fontStr(size, weight, fam);
    var m = c.measureText(String(text || ""));
    var a = m && m.actualBoundingBoxAscent;
    return (isFinite(a) && a > 0) ? a : size * 0.72;
  }

  /* ---------- 기록 → 도장 모델 ---------- */
  function enOf(name, bridge) {
    if (!name || !bridge || !bridge.countryEn) return "";
    return bridge.countryEn(name) || "";
  }

  function elevNumbers(s) {
    var out = [], re = /(\d[\d,]*)\s*(?:m\b|m\s|미터|M\b)/gi, m;
    s = String(s || "");
    while ((m = re.exec(s))) {
      var v = parseInt(m[1].replace(/,/g, ""), 10);
      if (isFinite(v) && v > 100 && v < 4500) out.push(v);
    }
    if (!out.length) {
      var any = s.match(/(\d[\d,]*)~/);
      if (any) {
        var v2 = parseInt(any[1].replace(/,/g, ""), 10);
        if (isFinite(v2) && v2 > 100) out.push(v2);
      }
    }
    return out;
  }

  function normName(s) {
    return String(s || "").toUpperCase()
      .replace(/[’'`]/g, "")
      .replace(/[^A-Z0-9\uac00-\ud7a3 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stampKey(rec) {
    if (rec.placeId) return "p:" + rec.placeId;
    if (rec.farm) return "f:" + (rec.country || "") + "|" + rec.farm;
    if (rec.beanId) return "b:" + rec.beanId;
    return "n:" + (rec.name || rec.id);
  }

  function buildStamp(rec, bridge) {
    var place = rec.placeId && bridge && bridge.place ? bridge.place(rec.placeId) : null;
    var bean = rec.beanId && bridge && bridge.bean ? bridge.bean(rec.beanId) : null;
    var countryEn = enOf(rec.country, bridge) || (place && place.nameEn) || "";
    var farmKo = rec.farm || (place && place.kind === "farm" ? place.name : "") || "";
    var farmEn = (place && place.nameEn) || "";
    var regionEn = "";
    var regionKo = rec.region || "";

    /* 농장이 없으면 산지(지역) 이름을 도장 가운데 글자로 씁니다 */
    if (!farmEn && !farmKo && regionKo) {
      farmKo = regionKo;
      if (bridge && bridge.regionEn) regionEn = bridge.regionEn(regionKo, rec.country) || "";
      farmEn = regionEn;
    }
    if (!farmEn && bean && bean.region) {
      farmKo = farmKo || bean.region;
    }

    var elev = [];
    if (place && place.elevation) elev = elevNumbers(place.elevation);
    if (!elev.length && bean && bean.elevation) elev = elevNumbers(bean.elevation);
    var elevMax = elev.length ? Math.max.apply(null, elev) : 0;

    var group = (bean && (bean.processGroup || bean.processId)) || "";
    group = String(group || "").toLowerCase();
    var procEn = PROC_EN[group] || "";
    if (!procEn) {
      var p = String((bean && bean.process) || "").toLowerCase();
      if (/워시|washed/.test(p)) procEn = "WASHED";
      else if (/내추럴|natural/.test(p)) procEn = "NATURAL";
      else if (/허니|honey/.test(p)) procEn = "HONEY";
      else if (/무산소|혐기|anaerob/.test(p)) procEn = "ANAEROBIC";
      else if (/디카페|decaf/.test(p)) procEn = "DECAF";
    }
    var inkKey = /anaerob|무산소|혐기/.test(group + procEn) ? "special"
      : /washed/.test(group + procEn) ? "washed"
        : /natural/.test(group + procEn) ? "natural"
          : /honey/.test(group + procEn) ? "honey" : "other";

    var d = String(rec.date || "");
    var m = d.match(/^(\d{4})-(\d{2})/);
    var month = m ? m[1].slice(2) + "." + m[2] : "";

    var idKey = String(rec.id || rec.name || "");
    var h = hash32(idKey);                       /* 회전·기울기는 기록마다 */
    var frameH = hash32("frame:" + (countryEn || rec.country || idKey));   /* 프레임 모양은 국가에 고정 */
    var shape = SHAPES[frameH % SHAPES.length];

    var topText = normName(countryEn || rec.country || "ORIGIN");
    var midText = normName(farmEn || farmKo || rec.name || "");
    if (!midText) midText = normName(countryEn || rec.country || "COFFEE");

    return {
      key: stampKey(rec), rec: rec, h: h,
      countryKo: rec.country || "", countryEn: normName(countryEn || ""),
      farmKo: farmKo, farmEn: normName(farmEn || ""),
      topText: topText, midText: midText,
      elevMax: elevMax, month: month, procEn: procEn,
      inkKey: inkKey, ink: INK[inkKey] || INK.other,
      shape: shape, regionKo: regionKo,
      beanName: rec.name || "", rating: rec.rating || 0,
      date: rec.date || "", note: rec.note || "", cafe: rec.cafe || "",
      processKo: (bean && bean.process) || ""
    };
  }

  function buildModel(records, bridge) {
    var recs = (records || []).slice().filter(function (r) { return r && r.id && r.name; });
    recs.sort(function (a, b) {
      return String(b.date || "").localeCompare(String(a.date || "")) || (b.createdAt || 0) - (a.createdAt || 0);
    });
    var byKey = Object.create(null), stamps = [];
    recs.forEach(function (r) {
      var k = stampKey(r);
      if (byKey[k] === undefined) { byKey[k] = stamps.length; stamps.push(buildStamp(r, bridge)); }
    });

    var cMap = Object.create(null), order = [];
    recs.forEach(function (r) {
      var c = r.country || "";
      if (!c) return;
      if (cMap[c] === undefined) { cMap[c] = 0; order.push(c); }
      cMap[c] += 1;
    });
    var countries = order.map(function (ko) {
      return { ko: ko, en: (bridge && bridge.countryEn ? bridge.countryEn(ko) : "") || "", n: cMap[ko] };
    }).sort(function (a, b) { return b.n - a.n; });

    var maxElev = 0;
    stamps.forEach(function (s) { if (s.elevMax > maxElev) maxElev = s.elevMax; });

    return {
      recs: recs, stamps: stamps, countries: countries,
      origins: countries.length, farms: stamps.length, maxElev: maxElev,
      totalCups: recs.length
    };
  }

  /* ---------- 프레임 경로 (도장 모양) ---------- */
  function circlePath(r) {
    return "M" + (-r) + " 0a" + r + " " + r + " 0 1 0 " + (2 * r) + " 0a" + r + " " + r + " 0 1 0 " + (-2 * r) + " 0z";
  }
  function ellipsePath(rx, ry) {
    return "M" + (-rx) + " 0a" + rx + " " + ry + " 0 1 0 " + (2 * rx) + " 0a" + rx + " " + ry + " 0 1 0 " + (-2 * rx) + " 0z";
  }
  function roundRectPath(w, h, r) {
    var x = -w / 2, y = -h / 2;
    return "M" + (x + r) + " " + y + "H" + (x + w - r) + "a" + r + " " + r + " 0 0 1 " + r + " " + r +
      "V" + (y + h - r) + "a" + r + " " + r + " 0 0 1 " + (-r) + " " + r +
      "H" + (x + r) + "a" + r + " " + r + " 0 0 1 " + (-r) + " " + (-r) +
      "V" + (y + r) + "a" + r + " " + r + " 0 0 1 " + r + " " + (-r) + "z";
  }
  function hexPath(w, h) {
    var x = w / 2, y = h / 2, k = Math.min(x, y) * 0.42;
    return "M" + (-x + k) + " " + (-y) + "H" + (x - k) + "L" + x + " 0L" + (x - k) + " " + y +
      "H" + (-x + k) + "L" + (-x) + " 0z";
  }

  /* 타원 도장은 납작해서 두 링 사이 여백이 좁습니다. 그 여백 폭(inset 단위)을 도장 폭에
     비례해 넓히고, 원호 글자를 그 여백의 한가운데에 앉혀야 글자가 링 선을 넘지 않습니다. */
  function ovalBand(w) { return Math.max(18, Math.round(w * 0.07)); }
  function ovalInnerInset(w) { return 12.6 + ovalBand(w); }   /* 안쪽 링 경로의 inset */

  function frameSpec(shape, w, h) {
    var out = [];
    if (shape === "oval") {
      var oIns = ovalInnerInset(w);
      out.push({ d: ellipsePath(w / 2 - 6, h / 2 - 6), w: 10 });
      out.push({ d: ellipsePath(w / 2 - oIns, h / 2 - oIns), w: 3.2 });
    } else if (shape === "rect") {
      var r = Math.min(w, h) * 0.13;
      out.push({ d: roundRectPath(w - 13, h - 13, r), w: 10.5 });
      out.push({ d: roundRectPath(w - 56, h - 56, r * 0.72), w: 3.2 });
    } else if (shape === "hex") {
      out.push({ d: hexPath(w - 9, h - 9), w: 10.5 });
      out.push({ d: hexPath((w - 9) * 0.9, (h - 9) * 0.9), w: 3.2 });
    } else if (shape === "doubleRing") {
      out.push({ d: circlePath(w / 2 - 8), w: 17 });
      out.push({ d: circlePath(w / 2 - 44), w: 5 });
    } else {
      out.push({ d: circlePath(w / 2 - 6), w: 10.5 });
      out.push({ d: circlePath(w / 2 - 31), w: 3.2 });
    }
    return out;
  }

  /* ---------- 도장 한 장의 글자 배치 ---------- */
  function wrapWords(text, maxW, size, weight, fam, tracking) {
    var words = String(text).split(" ").filter(Boolean);
    if (!words.length) return [""];
    var lines = [], cur = words[0];
    for (var i = 1; i < words.length; i++) {
      var t = cur + " " + words[i];
      if (textW(t, size, weight, fam, tracking) <= maxW) cur = t;
      else { lines.push(cur); cur = words[i]; }
    }
    lines.push(cur);
    if (lines.length > 3) lines = [lines[0], lines[1], lines.slice(2).join(" ")];
    return lines;
  }
  function fitSize(text, want, min, maxW, weight, fam, tracking) {
    var s = want;
    while (s > min && textW(text, s, weight, fam, tracking) > maxW) s -= 1;
    return s;
  }

  function stampGeo(spec, w, h) {
    var shape = spec.shape;
    var frames = frameSpec(shape, w, h);
    var texts = [];
    var isRound = shape === "ring" || shape === "doubleRing";
    var R = w / 2, ry = h / 2;
    var innerW = shape === "rect" ? w - 118 : shape === "hex" ? w - 150
      : shape === "oval" ? 2 * (w / 2 - ovalInnerInset(w) - 6) : w * 0.78;
    /* 타원: 안쪽 링 안쪽 반지름 — 이 타원 밖으로 글자가 나가면 링과 겹칩니다 */
    var ovalRx = w / 2 - ovalInnerInset(w), ovalRy = h / 2 - ovalInnerInset(w);

    /* ── 위: 국가 ── */
    var topWant = Math.round(w * 0.085);
    var topSize = topWant, topTracking = 0, topLines = [spec.topText];
    if (isRound || shape === "oval") {
      /* 호를 따라 쓰므로, 글자 폭 합이 호 길이를 넘지 않게 크기를 줄입니다 */
      var arcMid = 11 + ovalBand(w) / 2;                    /* 바깥 링 안쪽 모서리와 안쪽 링 바깥 모서리의 중앙 */
      var arcRx = isRound ? R * 0.76 : (w / 2) - arcMid;
      var maxArc = (isRound ? 1.15 * R : 1.18 * arcRx);
      if (!isRound) {                                       /* 타원은 여백 폭에 맞춰 조금 작게 */
        topSize = Math.round(w * 0.064);
      }
      topTracking = topSize * 0.24;
      var totalTop = textW(spec.topText, topSize, 700, STAMP_FONT, topTracking);
      if (totalTop > maxArc) {
        topSize = Math.max(Math.round(w * 0.036), Math.round(topSize * maxArc / totalTop));
        topTracking = topSize * 0.24;
      }
      if (isRound) texts.push({ t: spec.topText, arc: { rx: arcRx, ry: arcRx, theta: -Math.PI / 2, dir: 1 }, size: topSize, weight: 700, ls: topTracking });
      else texts.push({ t: spec.topText, arc: { rx: arcRx, ry: (h / 2) - arcMid, theta: -Math.PI / 2, dir: 1 }, size: topSize, weight: 700, ls: topTracking });
    } else {
      topLines = wrapWords(spec.topText, innerW * 0.92, topWant, 700, STAMP_FONT, 0);
      if (topLines.length > 2) topLines = [topLines[0], topLines.slice(1).join(" ")];
      topLines.forEach(function (ln) {
        topSize = Math.min(topSize, fitSize(ln, topWant, Math.round(w * 0.032), innerW * 0.92, 700, STAMP_FONT, 0));
      });
      topTracking = topSize * 0.2;
      var tTop = -(h / 2) + (shape === "hex" ? h * 0.245 : h * 0.215);
      topLines.forEach(function (ln, i) {
        texts.push({ t: ln, x: 0, y: tTop + i * topSize * 1.05, size: topSize, weight: 700, ls: topTracking, align: "center" });
      });
    }

    /* ── 가운데: 농장·워싱스테이션 ── */
    var midWant = shape === "oval" ? Math.round(Math.min(w * 0.103, h * 0.30)) : Math.round(w * (isRound ? 0.113 : 0.101));
    var midMax = innerW * (isRound || shape === "oval" ? 0.98 : 0.94);
    var lines = wrapWords(spec.midText, midMax, midWant, 700, STAMP_FONT, midWant * 0.03);
    var midSize = midWant;
    lines.forEach(function (ln) {
      midSize = Math.min(midSize, fitSize(ln, midWant, Math.round(w * 0.05), midMax, 700, STAMP_FONT, midWant * 0.03));
    });
    if (lines.length >= 3) midSize = Math.round(midSize * 0.88);
    var midTracking = midSize * 0.035;
    var lineH = midSize * 1.13;

    /* ── 아래: 고도·기록월 (+ 가공) ── */
    var bot = [];
    if (spec.elevMax) bot.push(num(spec.elevMax) + "M");
    if (spec.month) bot.push(spec.month);
    var botText = bot.join(" · ");
    var botSize = Math.round(w * 0.058);
    var procSize = Math.round(w * 0.043);

    if (isRound || shape === "oval") {
      if (shape === "oval") {
        /* 안쪽 타원이 좁아졌으니, 줄마다 그 높이에서의 타원 폭을 넘지 않게 크기를 줄입니다 */
        for (var oguard = 0; oguard < 12; oguard++) {
          var obH = (lines.length - 1) * lineH + midSize;
          var obTop = -ry * 0.04 - obH / 2 + midSize * 0.34;
          var oOver = false;
          for (var oli = 0; oli < lines.length; oli++) {
            var obase = obTop + oli * lineH;
            var oyEdge = Math.max(Math.abs(obase), Math.abs(obase - textAscent(lines[oli], midSize, 700, STAMP_FONT)));
            var ok2 = 1 - (oyEdge * oyEdge) / (ovalRy * ovalRy);
            var ohalf = ok2 > 0 ? (ovalRx - 10) * Math.sqrt(ok2) : 0;
            if (ohalf * 2 < textW(lines[oli], midSize, 700, STAMP_FONT, midTracking)) { oOver = true; break; }
          }
          if (!oOver) break;
          midSize = Math.round(midSize * 0.94);
          midTracking = midSize * 0.035;
          lineH = midSize * 1.13;
        }
      }
      var midBlockH = (lines.length - 1) * lineH + midSize;
      var midTop = (shape === "oval" ? -ry * 0.04 : -R * 0.06) - midBlockH / 2 + midSize * 0.34;
      lines.forEach(function (ln, i) {
        texts.push({ t: ln, x: 0, y: midTop + i * lineH, size: midSize, weight: 700, ls: midTracking, align: "center" });
      });
      var lastBase = midTop + (lines.length - 1) * lineH;
      var procY = lastBase + midSize * 0.86;
      if (spec.procEn && lines.length < 3 && procY < (isRound ? R * 0.40 : ry * 0.55)) {
        texts.push({ t: spec.procEn, x: 0, y: procY, size: procSize, weight: 700, ls: w * 0.011, align: "center", alpha: 0.85 });
      }
      if (botText) {
        if (isRound) texts.push({ t: botText, arc: { rx: R * 0.72, ry: R * 0.72, theta: Math.PI / 2, dir: -1 }, size: botSize, weight: 700, ls: botSize * 0.16 });
        else {
          /* 아래 고도·기록월은 곧은 줄 — 안쪽 타원 폭 안에 들어오도록 크기를 맞춥니다 */
          var oBotY = ry * 0.56;
          var obK = 1 - (oBotY * oBotY) / (ovalRy * ovalRy);
          var obAvail = obK > 0 ? 2 * (ovalRx - 10) * Math.sqrt(obK) : (w / 2) * 0.9;
          var bsz2 = Math.min(botSize, fitSize(botText, botSize, Math.round(w * 0.030), obAvail, 700, STAMP_FONT, botSize * 0.16));
          texts.push({ t: botText, x: 0, y: oBotY, size: bsz2, weight: 700, ls: bsz2 * 0.16, align: "center" });
        }
      }
    } else {
      var botPad = shape === "hex" ? h * 0.19 : h * 0.155;
      var botBase = (h / 2) - botPad;
      var procY2 = botBase - botSize * 1.7;
      var limit = (spec.procEn ? procY2 - procSize * 0.95 : botBase - botSize * 1.15);
      var midBlock = (lines.length - 1) * lineH + midSize;
      var topBase = -(h / 2) + (shape === "hex" ? h * 0.255 : h * 0.225);
      var topBlockBottom = topBase + (topLines.length - 1) * topSize * 1.05 + topSize * 0.35;
      var room = limit - topBlockBottom;
      if (midBlock > room) {
        var k = Math.max(0.62, room / midBlock);
        midSize = Math.round(midSize * k);
        lineH = midSize * 1.13;
        midBlock = (lines.length - 1) * lineH + midSize;
      }
      var midTop2 = topBlockBottom + (room - midBlock) / 2 + midSize * 0.78;
      lines.forEach(function (ln, i) {
        texts.push({ t: ln, x: 0, y: midTop2 + i * lineH, size: midSize, weight: 700, ls: midTracking, align: "center" });
      });
      if (spec.procEn) texts.push({ t: spec.procEn, x: 0, y: procY2, size: procSize, weight: 700, ls: w * 0.011, align: "center", alpha: 0.85 });
      if (botText) {
        var bsz = Math.min(botSize, fitSize(botText, botSize, Math.round(w * 0.034), innerW * 0.92, 700, STAMP_FONT, botSize * 0.16));
        texts.push({ t: botText, x: 0, y: botBase, size: bsz, weight: 700, ls: bsz * 0.16, align: "center" });
      }
    }

    return { frames: frames, texts: texts, w: w, h: h };
  }

  /* ---------- 캔버스 그리기 도구 ---------- */
  function drawTracked(ctx, text, x, y, size, tracking, align) {
    text = String(text || "");
    if (!text) return;
    var total = 0, i, widths = [];
    for (i = 0; i < text.length; i++) {
      var wch = ctx.measureText(text[i]).width;
      widths.push(wch);
      total += wch + (i < text.length - 1 ? tracking : 0);
    }
    var cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
    for (i = 0; i < text.length; i++) {
      ctx.fillText(text[i], cx, y);
      cx += widths[i] + tracking;
    }
  }

  function drawArcText(ctx, text, size, tracking, arc) {
    text = String(text || "");
    if (!text) return;
    var widths = [], total = 0, i;
    for (i = 0; i < text.length; i++) {
      var wch = ctx.measureText(text[i]).width;
      widths.push(wch);
      total += wch + (i < text.length - 1 ? tracking : 0);
    }
    function advance(th, dist) {
      var steps = Math.max(6, Math.ceil(Math.abs(dist) / 5));
      var d = dist / steps;
      for (var k = 0; k < steps; k++) {
        var speed = Math.hypot(arc.rx * Math.sin(th), arc.ry * Math.cos(th)) || 1;
        th += arc.dir * d / speed;
      }
      return th;
    }
    var acc = -total / 2;
    for (i = 0; i < text.length; i++) {
      var off = acc + widths[i] / 2;
      var th = advance(arc.theta, off);
      var px = arc.rx * Math.cos(th), py = arc.ry * Math.sin(th);
      var dx = -arc.rx * Math.sin(th) * arc.dir, dy = arc.ry * Math.cos(th) * arc.dir;
      var rot = Math.atan2(dy, dx);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rot);
      ctx.fillText(text[i], 0, size * 0.34);
      ctx.restore();
      acc += widths[i] + tracking;
    }
  }

  function drawStampTo(ctx, spec, geo) {
    /* 잉크는 살짝 비치게 — 진짜 도장처럼 */
    ctx.globalAlpha = 0.93;
    ctx.strokeStyle = spec.ink;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    geo.frames.forEach(function (f) {
      ctx.lineWidth = f.w;
      ctx.stroke(new Path2D(f.d));
    });
    ctx.fillStyle = spec.ink;
    geo.texts.forEach(function (t) {
      ctx.save();
      ctx.globalAlpha = 0.93 * (t.alpha || 1);
      ctx.font = fontStr(t.size, t.weight || 700, STAMP_FONT);
      if (t.arc) drawArcText(ctx, t.t, t.size, t.ls || 0, t.arc);
      else {
        var y = t.y;
        if (t.arc === undefined && t.alphay) y += 0;
        drawTracked(ctx, t.t, t.x || 0, y, t.size, t.ls || 0, t.align || "center");
      }
      ctx.restore();
    });
    ctx.globalAlpha = 1;
  }

  /* 잉크가 살짝 닳은 질감 — 결정적 난수라 미리보기와 저장 PNG가 똑같습니다 */
  function erodeInk(ctx, geo, seed) {
    var rnd = mulberry(seed >>> 0);
    var w = geo.w, h = geo.h;
    ctx.globalCompositeOperation = "destination-out";
    var i, n = 420;
    for (i = 0; i < n; i++) {
      var a = rnd() * Math.PI * 2, rr = Math.pow(rnd(), 0.55) * 0.52;
      var x = Math.cos(a) * rr * w, y = Math.sin(a) * rr * h;
      var r = 0.6 + rnd() * 3.1;
      ctx.globalAlpha = 0.05 + rnd() * 0.4;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    /* 테두리 쪽이 더 닳는 느낌 */
    for (i = 0; i < 150; i++) {
      var t = rnd() * Math.PI * 2, k = 0.86 + rnd() * 0.16;
      var px = Math.cos(t) * w / 2 * k, py = Math.sin(t) * h / 2 * k;
      ctx.globalAlpha = 0.12 + rnd() * 0.5;
      ctx.beginPath(); ctx.arc(px, py, 0.8 + rnd() * 3.6, 0, Math.PI * 2); ctx.fill();
    }
    /* 짧은 긁힘 */
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = "#000";
    for (i = 0; i < 7; i++) {
      var ax = (rnd() - 0.5) * w * 0.8, ay = (rnd() - 0.5) * h * 0.8;
      ctx.lineWidth = 1 + rnd() * 1.6;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + (rnd() - 0.5) * 26, ay + (rnd() - 0.5) * 16);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  function stampCanvas(spec, w, h, scale) {
    scale = scale || 1;
    var pad = Math.round(Math.max(w, h) * 0.16);
    var cw = Math.round((w + pad * 2) * scale), chh = Math.round((h + pad * 2) * scale);
    var cv = document.createElement("canvas");
    cv.width = cw; cv.height = chh;
    var ctx = cv.getContext("2d");
    ctx.scale(scale, scale);
    ctx.translate(cw / (2 * scale), chh / (2 * scale));
    var geo = stampGeo(spec, w, h);
    drawStampTo(ctx, spec, geo);
    erodeInk(ctx, geo, spec.h);
    return { canvas: cv, pad: pad };
  }

  /* ---------- 도장 SVG (획득 애니메이션·상세 팝오버용) ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function stampSVG(spec, w, h, opts) {
    opts = opts || {};
    var geo = stampGeo(spec, w, h);
    var pad = Math.round(Math.max(w, h) * 0.1);
    var vb = [-w / 2 - pad, -h / 2 - pad, w + pad * 2, h + pad * 2];
    var out = [];
    out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb.join(" ") + '" width="' + Math.round(w + pad * 2) + '" height="' + Math.round(h + pad * 2) + '" role="img" aria-label="' + esc(spec.topText + " " + spec.midText + " " + (uiLang() === "ja" ? "スタンプ" : uiLang() === "en" ? "stamp" : "도장")) + '">');
    if (opts.rough) {
      out.push('<defs><filter id="ppr" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="3" seed="' + (spec.h % 97) + '" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G"/></filter></defs>');
    }
    out.push('<g fill="none" stroke="' + spec.ink + '" stroke-linecap="round" stroke-linejoin="round"' + (opts.rough ? ' filter="url(#ppr)"' : "") + ' opacity="0.94">');
    geo.frames.forEach(function (f) { out.push('<path d="' + f.d + '" stroke-width="' + f.w + '"/>'); });
    out.push("</g>");
    out.push('<g fill="' + spec.ink + '" font-family=\'' + STAMP_FONT + '\' opacity="0.94"' + (opts.rough ? ' filter="url(#ppr)"' : "") + ">");
    geo.texts.forEach(function (t) {
      if (t.arc) {
        /* 호를 따라 글자 하나씩 */
        var i, acc = 0, widths = [], total = 0;
        var c2 = mctx();
        c2.font = fontStr(t.size, t.weight || 700, STAMP_FONT);
        for (i = 0; i < t.t.length; i++) {
          var wch = c2.measureText(t.t[i]).width;
          widths.push(wch);
          total += wch + (i < t.t.length - 1 ? (t.ls || 0) : 0);
        }
        acc = -total / 2;
        for (i = 0; i < t.t.length; i++) {
          var off = acc + widths[i] / 2;
          var th = t.arc.theta, steps = Math.max(6, Math.ceil(Math.abs(off) / 5)), d = off / steps;
          for (var k = 0; k < steps; k++) {
            var speed = Math.hypot(t.arc.rx * Math.sin(th), t.arc.ry * Math.cos(th)) || 1;
            th += t.arc.dir * d / speed;
          }
          var px = t.arc.rx * Math.cos(th), py = t.arc.ry * Math.sin(th);
          /* 글자 진행 방향(접선) = (-rx sinθ, ry cosθ)·dir — Canvas drawArcText 와 같은 식.
             atan2(dx, dy) 로 넘기면 위·아래 호가 뒤집히므로 반드시 (dy, dx) 순서 */
          var dx = -t.arc.rx * Math.sin(th) * t.arc.dir;
          var dy = t.arc.ry * Math.cos(th) * t.arc.dir;
          var rot = Math.atan2(dy, dx) * 180 / Math.PI;
          out.push('<text x="' + px.toFixed(2) + '" y="' + py.toFixed(2) + '" font-size="' + t.size + '" font-weight="700" text-anchor="middle" transform="rotate(' + rot.toFixed(2) + " " + px.toFixed(2) + " " + py.toFixed(2) + ')" dy="' + (t.size * 0.34).toFixed(1) + '">' + esc(t.t[i]) + "</text>");
          acc += widths[i] + (t.ls || 0);
        }
      } else {
        out.push('<text x="' + (t.x || 0) + '" y="' + t.y.toFixed(1) + '" font-size="' + t.size + '" font-weight="' + (t.weight || 700) + '" text-anchor="' + (t.align === "center" ? "middle" : t.align === "right" ? "end" : "start") + '" letter-spacing="' + (t.ls || 0).toFixed(2) + '" opacity="' + (t.alpha || 1) + '">' + esc(t.t) + "</text>");
      }
    });
    out.push("</g></svg>");
    return out.join("");
  }

  /* ---------- 미니 지도 (choropleth) ---------- */
  var MAP_BOX = { x: M, y: 236, w: 566, h: 272 };
  var LAT_TOP = 70, LAT_SPAN = 140;

  function projX(lon) { return MAP_BOX.x + (lon + 180) / 360 * MAP_BOX.w; }
  function projY(lat) { return MAP_BOX.y + (LAT_TOP - lat) / LAT_SPAN * MAP_BOX.h; }
  function countryPath(rings) {
    var d = [];
    rings.forEach(function (ring) {
      if (!ring || ring.length < 3) return;
      var prev = null, pen = false;
      for (var i = 0; i < ring.length; i++) {
        var lon = ring[i][0], lat = ring[i][1];
        /* 날짜변경선(±180°)을 넘는 구간은 선을 잇지 않고 끊습니다 */
        if (prev !== null && Math.abs(lon - prev) > 180) pen = false;
        d.push((pen ? "L" : "M") + projX(lon).toFixed(1) + " " + projY(lat).toFixed(1));
        pen = true; prev = lon;
      }
      d.push("Z");
    });
    return d.join("");
  }

  function tierColor(n) {
    if (!n) return C.landOff;
    if (n === 1) return C.greenSoft;
    if (n <= 3) return C.greenMid;
    return C.green;
  }
  function tierEdge(n) {
    if (!n) return "#DDDBD5";
    if (n === 1) return "#8FB39F";
    if (n <= 3) return "#3E6C4C";
    return "#0F2A18";
  }

  function drawMiniMap(ctx, counts, hits) {
    var data = window.CI_PASSPORT_MAP || {};
    var land = data.land || [], origins = data.origins || [];
    var byKo = {};
    origins.forEach(function (o) { byKo[o.k] = o; });

    /* 바다 없이 종이 위에 육지 윤곽만 — 여권 속지 느낌 */
    ctx.save();
    ctx.lineJoin = "round";
    land.forEach(function (o) {
      var p = new Path2D(countryPath(o.r));
      ctx.fillStyle = C.landFill;
      ctx.fill(p);
      ctx.strokeStyle = C.landEdge;
      ctx.lineWidth = 1;
      ctx.stroke(p);
    });

    origins.forEach(function (o) {
      var n = counts[o.k] || 0;
      var p = new Path2D(countryPath(o.r));
      ctx.fillStyle = tierColor(n);
      ctx.fill(p);
      ctx.strokeStyle = tierEdge(n);
      ctx.lineWidth = n ? 1.4 : 0.9;
      ctx.stroke(p);
      if (hits && (n || true)) hits.push({ kind: "country", ko: o.k, en: o.e, n: n, path: p });
    });
    ctx.restore();
  }

  function drawLegend(ctx) {
    /* 지도 아래 작은 범례 — 0회 / 1회 / 2~3회 / 4회+ */
    var y = MAP_BOX.y + MAP_BOX.h + 34;
    var x = M;
    var items = [{ n: 0, t: "0" }, { n: 1, t: "1" }, { n: 2, t: "2–3" }, { n: 4, t: "4+" }];
    ctx.font = fontStr(18, 700, MONO);
    ctx.fillStyle = C.inkFaint;
    drawTracked(ctx, "STAMPS", x, y + 6, 18, 2.4, "left");
    x += textW("STAMPS", 18, 700, MONO, 2.4) + 16;
    items.forEach(function (it) {
      ctx.fillStyle = tierColor(it.n);
      ctx.fillRect(x, y - 8, 16, 16);
      ctx.strokeStyle = tierEdge(it.n);
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y - 7.5, 15, 15);
      ctx.fillStyle = C.inkFaint;
      drawTracked(ctx, it.t, x + 22, y + 6, 17, 1.2, "left");
      x += 22 + textW(it.t, 17, 700, MONO, 1.2) + 18;
    });
  }

  /* ---------- 카드 전체 ---------- */
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function paperTexture(ctx) {
    /* 아주 옅은 종이 결 — 결정적 난수 */
    var rnd = mulberry(20261207);
    ctx.save();
    for (var i = 0; i < 900; i++) {
      var x = rnd() * W, y = rnd() * H, r = 0.6 + rnd() * 1.6;
      ctx.globalAlpha = 0.02 + rnd() * 0.03;
      ctx.fillStyle = "#8C887E";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    /* 위아래 아주 옅은 그라데이션 */
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(120,112,100,0.05)");
    g.addColorStop(0.12, "rgba(120,112,100,0)");
    g.addColorStop(0.9, "rgba(120,112,100,0)");
    g.addColorStop(1, "rgba(120,112,100,0.05)");
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function layoutStamps(list) {
    var n = list.length;
    var AREA = { x: 0, y: 662, w: W, h: 1040 };
    var T = {
      1: [[0.5, 0.47]],
      2: [[0.34, 0.30], [0.66, 0.68]],
      3: [[0.30, 0.19], [0.68, 0.39], [0.44, 0.75]],
      4: [[0.30, 0.19], [0.655, 0.32], [0.335, 0.655], [0.655, 0.80]],
      5: [[0.28, 0.13], [0.64, 0.22], [0.34, 0.42], [0.68, 0.60], [0.45, 0.84]],
      6: [[0.26, 0.11], [0.60, 0.17], [0.34, 0.36], [0.68, 0.47], [0.32, 0.67], [0.64, 0.82]]
    };
    var tpl = T[n] || T[4];
    var base = n <= 1 ? 640 : n === 2 ? 576 : n === 3 ? 524 : 516;
    if (n === 5) base = 440;
    if (n > 5) base = 404;
    var slots = [];
    for (var i = 0; i < n; i++) {
      var s = tpl[i % tpl.length];
      var rnd = mulberry((list[i].h ^ 0x9E3779B1) >>> 0);
      var jx = (rnd() - 0.5) * 0.045, jy = (rnd() - 0.5) * 0.05;
      var rot = (rnd() - 0.5) * 14;        /* -7° ~ +7° */
      slots.push({
        cx: AREA.x + (s[0] + jx) * AREA.w,
        cy: AREA.y + (s[1] + jy) * AREA.h,
        rot: rot, base: base
      });
    }
    return slots;
  }

  function stampDims(spec, base) {
    var w = base;
    var h = base;
    if (spec.shape === "oval") h = Math.round(base * 0.62);
    else if (spec.shape === "rect") h = Math.round(base * 0.55);
    else if (spec.shape === "hex") h = Math.round(base * 0.74);
    /* 이름이 길면 조금 넓게 */
    var need = textW(spec.midText, w * 0.098, 700, STAMP_FONT, 0) * 1.06;
    var cap = base * 1.08;
    if (need > w * 0.92) w = Math.min(cap, need / 0.92);
    if (spec.shape === "oval") h = Math.round(w * 0.62);
    if (spec.shape === "rect") h = Math.round(w * 0.55);
    if (spec.shape === "hex") h = Math.round(w * 0.74);
    return { w: Math.round(w), h: Math.round(h) };
  }

  function drawCard(ctx, model, opts) {
    opts = opts || {};
    var hits = { stamps: [], countries: [] };
    ctx.clearRect(0, 0, W, H);

    /* 카드 종이 */
    ctx.save();
    roundRect(ctx, 6, 6, W - 12, H - 12, 44);
    ctx.fillStyle = C.paper;
    ctx.fill();
    ctx.clip();
    paperTexture(ctx);
    ctx.restore();
    roundRect(ctx, 6.5, 6.5, W - 13, H - 13, 44);
    ctx.strokeStyle = C.edgeHi;
    ctx.lineWidth = 2;
    ctx.stroke();

    /* 헤더 */
    var hy = 148;
    ctx.fillStyle = C.ink;
    ctx.font = fontStr(24, 700, MONO);
    var t1 = "ONCOFFEELOG";
    drawTracked(ctx, t1, M, hy, 24, 4.4, "left");
    var x2 = M + textW(t1, 24, 700, MONO, 4.4) + 14;
    ctx.fillStyle = C.inkFaint;
    drawTracked(ctx, "·", x2, hy, 24, 0, "left");
    x2 += 18;
    ctx.fillStyle = C.inkSoft;
    drawTracked(ctx, "COFFEE PASSPORT", x2, hy, 24, 4.4, "left");

    /* 필터 국가 배지 */
    if (model.filter) {
      var badge = String(model.filterEn || model.filter || "").toUpperCase();
      var bs = 20, btrack = 3;
      var bw = textW(badge, bs, 700, MONO, btrack) + 30;
      var bx = W - M - bw, by = hy - 24;
      ctx.strokeStyle = C.edgeHi;
      ctx.lineWidth = 1.4;
      roundRect(ctx, bx, by, bw, 34, 6);
      ctx.stroke();
      ctx.fillStyle = C.green;
      ctx.font = fontStr(bs, 700, MONO);
      drawTracked(ctx, badge, bx + 15, by + 24, bs, btrack, "left");
    }

    ctx.strokeStyle = C.hair;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(M, 190); ctx.lineTo(W - M, 190); ctx.stroke();

    /* 지도 + 지표 */
    drawMiniMap(ctx, model.countByCountry, hits.countries);
    drawLegend(ctx);

    var mb = { x: 692, y: MAP_BOX.y, w: W - M - 692, h: MAP_BOX.h };
    var stats = [
      { k: "ORIGINS", v: String(model.viewOrigins != null ? model.viewOrigins : model.origins) },
      { k: "FARMS", v: String(model.viewFarms != null ? model.viewFarms : model.farms) },
      { k: "MAX", v: (model.viewMax || model.maxElev) ? num(model.viewMax || model.maxElev) + "M" : "—" }
    ];
    var gap = 10, bh = (mb.h - gap * 2) / 3;
    stats.forEach(function (st, i) {
      var y = mb.y + i * (bh + gap);
      roundRect(ctx, mb.x, y, mb.w, bh, 8);
      ctx.strokeStyle = C.hairSoft;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = C.inkFaint;
      ctx.font = fontStr(17, 700, MONO);
      drawTracked(ctx, st.k, mb.x + 20, y + 30, 17, 2.6, "left");
      ctx.fillStyle = C.green;
      var vs = fitSize(st.v, 40, 24, mb.w - 40, 700, MONO, 0);
      ctx.font = fontStr(vs, 700, MONO);
      drawTracked(ctx, st.v, mb.x + 20, y + bh - 18, vs, vs * 0.02, "left");
    });

    /* 도장 영역 */
    var pageStamps = model.pageStamps;
    if (!pageStamps.length) {
      drawEmpty(ctx);
    } else {
      var slots = layoutStamps(pageStamps);
      for (var i = 0; i < pageStamps.length; i++) {
        var spec = pageStamps[i], slot = slots[i];
        var d = stampDims(spec, slot.base);
        var made = stampCanvas(spec, d.w, d.h, 1);
        ctx.save();
        ctx.translate(slot.cx, slot.cy);
        ctx.rotate(slot.rot * Math.PI / 180);
        ctx.drawImage(made.canvas, -made.canvas.width / 2, -made.canvas.height / 2);
        ctx.restore();
        hits.stamps.push({ spec: spec, cx: slot.cx, cy: slot.cy, w: d.w, h: d.h, rot: slot.rot });
      }
    }

    /* 페이지 표시 */
    if (model.pages > 1) {
      var py = 1706;
      ctx.fillStyle = C.inkSoft;
      ctx.font = fontStr(24, 700, MONO);
      var label = (model.page + 1) + " / " + model.pages;
      var lw = textW(label, 24, 700, MONO, 3);
      drawTracked(ctx, label, W / 2, py, 24, 3, "center");
      ctx.fillStyle = C.inkFaint;
      drawTracked(ctx, "‹", W / 2 - lw / 2 - 46, py, 26, 0, "center");
      drawTracked(ctx, "›", W / 2 + lw / 2 + 46, py, 26, 0, "center");
      hits.pager = true;
    }

    /* MRZ */
    ctx.fillStyle = C.inkFaint;
    ctx.font = fontStr(30, 700, MONO);
    var mrz = "P<COF<<ONCOFFEELOG<<<<<<<<<<2026";
    var mw = textW(mrz, 30, 700, MONO, 4.6);
    drawTracked(ctx, mrz, (W - mw) / 2, 1806, 30, 4.6, "left");
    ctx.fillStyle = "#B3B0A8";
    ctx.font = fontStr(21, 700, MONO);
    var dom = "oncoffeelog.com";
    var dw = textW(dom, 21, 700, MONO, 3.2);
    drawTracked(ctx, dom, (W - dw) / 2, 1862, 21, 3.2, "left");

    return hits;
  }

  function drawEmpty(ctx) {
    var cx = W / 2, cy = 1070, r = 196;
    ctx.save();
    ctx.strokeStyle = "#D6D3CB";
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 12]);
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = C.inkFaint;
    ctx.font = fontStr(34, 700, MONO);
    drawTracked(ctx, "NO STAMP YET", cx, cy - 6, 34, 5, "center");
    ctx.fillStyle = C.inkSoft;
    ctx.font = "600 30px " + SANS;
    drawTracked(ctx, say("emptyLine1"), cx, cy + 62, 30, 0, "center");
    drawTracked(ctx, say("emptyLine2"), cx, cy + 104, 30, 0, "center");
    ctx.restore();
  }

  /* ---------- 화면(카드) 크기에 맞춘 히트 테스트 ---------- */
  function hitTest(hits, x, y, ctx) {
    var i;
    for (i = hits.stamps.length - 1; i >= 0; i--) {
      var s = hits.stamps[i];
      var dx = x - s.cx, dy = y - s.cy;
      var th = -s.rot * Math.PI / 180;
      var lx = dx * Math.cos(th) - dy * Math.sin(th);
      var ly = dx * Math.sin(th) + dy * Math.cos(th);
      if (Math.abs(lx) <= s.w / 2 && Math.abs(ly) <= s.h / 2) return { kind: "stamp", hit: s };
    }
    for (i = 0; i < hits.countries.length; i++) {
      var c = hits.countries[i];
      if (ctx.isPointInPath(c.path, x, y)) return { kind: "country", hit: c };
    }
    if (hits.pager) {
      if (Math.abs(y - 1706) < 70) {
        if (x < W / 2 - 40) return { kind: "prev" };
        if (x > W / 2 + 40) return { kind: "next" };
      }
    }
    return null;
  }

  /* ================= 공개 API ================= */
  var bridge = null, model = null, canvasEl = null, ctx = null, hits = null;
  var PAGE_SIZE = 4;
  var filterKo = null, page = 0;

  function rebuild() {
    model = buildModel(bridge && bridge.records ? bridge.records() : [], bridge);
    model.countByCountry = {};
    model.recs.forEach(function (r) { if (r.country) model.countByCountry[r.country] = (model.countByCountry[r.country] || 0) + 1; });
    model.filter = filterKo;
    if (filterKo) {
      var c = model.countries.filter(function (x) { return x.ko === filterKo; })[0];
      model.filterEn = c ? c.en : "";
    }
    var list = filterKo ? model.stamps.filter(function (s) { return s.rec.country === filterKo; }) : model.stamps;
    model.filtered = list;
    model.pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (page > model.pages - 1) page = model.pages - 1;
    if (page < 0) page = 0;
    model.page = page;
    model.pageStamps = list.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
    /* 지표는 지금 보고 있는 범위(전체 또는 국가)의 숫자입니다 */
    var vMax = 0;
    list.forEach(function (st) { if (st.elevMax > vMax) vMax = st.elevMax; });
    model.viewOrigins = filterKo ? 1 : model.origins;
    model.viewFarms = list.length;
    model.viewMax = vMax;
  }

  function render() {
    if (!canvasEl) return;
    rebuild();
    ctx = canvasEl.getContext("2d");
    hits = drawCard(ctx, model, {});
    if (bridge && bridge.onRender) bridge.onRender(model, hits);
  }

  function pageMove(d) {
    var n = model.pages;
    if (n < 2) return;
    page = (page + d + n) % n;
    render();
  }

  function setFilter(ko) {
    if (ko && filterKo === ko) ko = null;      /* 같은 국가를 다시 누르면 전체로 */
    filterKo = ko || null;
    page = 0;
    render();
    renderChips();
  }

  function activate() {
    render();
  }

  function save() {
    if (!model || !model.recs.length) {
      if (bridge && bridge.toast) bridge.toast(say("needRecord"));
      return Promise.resolve(false);
    }
    return new Promise(function (resolve) {
      var out = document.createElement("canvas");
      out.width = W; out.height = H;
      var octx = out.getContext("2d");
      drawCard(octx, model, { export: true });
      try {
        if (window.gtag) window.gtag("event", "passport_card_save", { card: "passport_9x16", filter: filterKo || "all", page: page + 1 });
      } catch (e) {}
      out.toBlob(function (blob) {
        if (!blob) { resolve(false); return; }
        var d = new Date();
        var name = "oncoffeelog-passport-" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + ".png";
        var u = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = u; a.download = name; a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 8000);
        resolve(true);
      }, "image/png");
    });
  }

  /* 획득 애니메이션 — 방금 찍힌 도장이 “탁” 하고 내려앉습니다 */
  function announce(rec) {
    if (!rec) return;
    var spec = buildStamp(rec, bridge);
    var d = stampDims(spec, 420);
    var svg = stampSVG(spec, d.w, d.h, { rough: true });
    var wrap = document.createElement("div");
    wrap.className = "ppStampFx";
    wrap.setAttribute("aria-hidden", "true");
    wrap.innerHTML =
      '<div class="ppFxInk">' + svg + "</div>" +
      '<div class="ppFxRing"></div>' +
      '<div class="ppFxTxt"><b>' + esc(spec.topText) + "</b><span>" + esc(say("stamped")) + "</span></div>";
    document.body.appendChild(wrap);
    if (navigator.vibrate) { try { navigator.vibrate([12, 40, 22]); } catch (e) {} }
    setTimeout(function () { wrap.classList.add("out"); }, 1500);
    setTimeout(function () { wrap.remove(); }, 2300);
  }

  function init(b) {
    bridge = b || {};
    canvasEl = document.getElementById("ppCanvas");
    ctx = canvasEl ? canvasEl.getContext("2d") : null;

    var chips = document.getElementById("ppChips");
    if (chips) {
      chips.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-pp-country]");
        if (!btn) return;
        setFilter(btn.getAttribute("data-pp-country") || null);
      });
    }

    var saveBtn = document.getElementById("ppSave");
    if (saveBtn) {
      saveBtn.addEventListener("click", function () {
        var label = saveBtn.textContent;
        saveBtn.disabled = true;
        save().then(function (ok) {
          saveBtn.disabled = false;
          if (ok) {
            saveBtn.textContent = say("saved");
            if (bridge.toast) bridge.toast(say("saveToast"));
            setTimeout(function () { saveBtn.textContent = label; }, 2000);
          } else if (bridge.toast) bridge.toast(say("saveFail"));
        });
      });
    }

    var startBtn = document.getElementById("ppStart");
    if (startBtn) startBtn.addEventListener("click", function () { if (bridge.goRecord) bridge.goRecord(); });

    if (canvasEl) {
      canvasEl.addEventListener("click", function (e) {
        if (!hits || !ctx) return;
        var r = canvasEl.getBoundingClientRect();
        var x = (e.clientX - r.left) * W / r.width;
        var y = (e.clientY - r.top) * H / r.height;
        var h = hitTest(hits, x, y, ctx);
        if (!h) return;
        if (h.kind === "stamp") { if (bridge.openDetail) bridge.openDetail(h.hit.spec); }
        else if (h.kind === "country") setFilter(h.hit.ko);
        else if (h.kind === "prev") pageMove(-1);
        else if (h.kind === "next") pageMove(1);
      });
      canvasEl.addEventListener("mousemove", function (e) {
        if (!hits || !ctx) return;
        var r = canvasEl.getBoundingClientRect();
        var h = hitTest(hits, (e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height, ctx);
        canvasEl.style.cursor = h ? "pointer" : "default";
      });
    }

    document.addEventListener("keydown", function (e) {
      var panel = document.getElementById("panelPassport");
      if (!panel || !panel.classList.contains("active")) return;
      if (e.key === "ArrowLeft") pageMove(-1);
      else if (e.key === "ArrowRight") pageMove(1);
    });

    /* 언어를 바꾸면 카드 안 안내문·국가 칩도 그 언어로 다시 그립니다 (i18n.js의 ci:lang) */
    document.addEventListener("ci:lang", function () { render(); renderChips(); });

    render();
    renderChips();
  }

  function renderChips() {
    var box = document.getElementById("ppChips");
    if (!box || !model) return;
    var all = model.recs.length;
    var html = ['<button type="button" class="ppchip' + (filterKo ? "" : " on") + '" data-pp-country="">' + esc(say("all")) + " <b>" + all + "</b></button>"];
    model.countries.forEach(function (c) {
      var label = uiLang() === "ko" ? c.ko
        : ((bridge && bridge.countryLabel ? bridge.countryLabel(c.ko) : "") || c.en || c.ko);
      html.push('<button type="button" class="ppchip' + (filterKo === c.ko ? " on" : "") + '" data-pp-country="' + esc(c.ko) + '">' +
        esc(label) + " <b>" + c.n + "</b></button>");
    });
    box.innerHTML = html.join("");
  }

  window.CIPassport = {
    init: init,
    refresh: function () { render(); renderChips(); },
    activate: activate,
    announce: announce,
    render: render,
    save: save,
    setFilter: function (ko) { setFilter(ko); renderChips(); },
    state: function () { return model; },
    hits: function () { return hits; },
    stampSVG: stampSVG,
    _dims: stampDims,
    buildStamp: buildStamp,
    shapes: SHAPE_KO
  };
})();
