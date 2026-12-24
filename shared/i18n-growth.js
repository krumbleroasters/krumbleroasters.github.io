/* shared/i18n-growth.js — 2026-12-24 무콘텐츠 성장 정비(1~3번) 문구의 영·일 번역
 *
 * i18n-*.js 사전은 그대로 두고, 이 파일이 i18n.js보다 먼저 불려 필요한 항목만 덧붙입니다.
 * index.html · farms.html 에서만 불러오며, 사전에 같은 열쇠가 이미 있으면 건드리지 않습니다.
 * 형식은 i18n-data.js 와 같습니다: "한국어": "English||日本語"
 */
(function () {
  var D = window.CI_I18N || (window.CI_I18N = {});
  D.text = D.text || {}; D.html = D.html || {};
  function add(m, k, v) { if (k && !m[k]) m[k] = v; }

  /* ---------- 홈(index.html) ---------- */
  var TITLE_HOME = "커피 산지 지도 | 생두 3,108종과 생산 농장 정보 · 온커피로그";
  var DESC_HOME = "에티오피아 게샤부터 파나마 게샤까지. 생두 3,108종과 산지 756곳을 지도에서 찾아보세요. 생산 농장, 고도, 품종과 가공 정보를 함께 확인할 수 있습니다.";
  add(D.text, TITLE_HOME, "Coffee origin map · 3,108 green beans and producer farms — ONCOFFEELOG||コーヒー産地マップ｜生豆3,108種と生産農園情報 — ONCOFFEELOG");
  add(D.text, DESC_HOME, "From Ethiopian Gesha to Panamanian Geisha: find 3,108 green coffees and 756 origins on the map, with farms, elevation, varieties and process.||エチオピアのゲシャからパナマのゲイシャまで。生豆3,108種と産地756か所を地図で探せます。生産農園、標高、品種、精製情報も一緒に確認できます。");
  add(D.text, "세계 커피 산지와 생산 농장을 한눈에", "World coffee origins and farms at a glance||世界のコーヒー産地と生産農園をひと目で");
  add(D.html, "세계 커피 산지와 생산 농장을 한눈에 마시거나 사 간 원두의 산지·농장을 지도에서 만나보세요.",
    "World coffee origins and farms <em>at a glance</em> <small id=\"ledeSub\">Find where the beans you drank or bought were grown.</small>||世界のコーヒー産地と生産農園を<em>ひと目で</em> <small id=\"ledeSub\">飲んだ豆、買った豆の産地と農園を地図で見てみましょう。</small>");
  add(D.text, "온커피로그의 새로운 농장 기록과 커피 이야기는 인스타그램에서도 만나보실 수 있습니다.",
    "New farm stories and coffee notes from ONCOFFEELOG are also on Instagram.||オンコーヒーログの新しい農園記録とコーヒーの話はInstagramでも見られます。");

  /* ---------- 농장 아카이브(farms.html) ---------- */
  var TITLE_FARMS = "세계 명문 커피 농장 477곳 아카이브 | 생산자·역사·고도·수상 기록 · 온커피로그";
  var DESC_FARMS = "파나마 에스메랄다부터 에티오피아 게샤 빌리지까지. 세계 명문 커피 농장 477곳의 생산자, 농장 연혁, 재배 고도와 주요 수상 기록을 확인하세요.";
  add(D.text, TITLE_FARMS, "477 notable specialty coffee farms — producers, history, elevation and awards | ONCOFFEELOG||世界の名門スペシャルティコーヒー農園477 — 生産者・歴史・標高・受賞記録 | オンコーヒーログ");
  add(D.text, DESC_FARMS, "From Esmeralda in Panama to Gesha Village in Ethiopia: explore producers, histories, growing elevation and major awards of 477 notable coffee farms.||パナマのエスメラルダからエチオピアのゲシャビレッジまで。世界の名門コーヒー農園477か所の生産者、沿革、栽培標高、主な受賞記録を確認できます。");
  add(D.html, "세계 명문 스페셜티 커피 농장 아카이브",
    "World's notable specialty <em>coffee farm archive</em>||世界の名門スペシャルティ<em>コーヒー農園アーカイブ</em>");
  add(D.text, "온커피로그는 세계 주요 스페셜티 커피 농장의 생산자, 재배 환경, 고도, 품종과 확인된 수상 기록을 정리한 아카이브입니다. 현재 477개 농장의 기록을 확인할 수 있습니다.",
    "ONCOFFEELOG is an archive of the world's notable specialty coffee farms — producers, growing conditions, elevation, varieties and verified awards. Records for 477 farms are available now.||オンコーヒーログは、世界の主なスペシャルティコーヒー農園の生産者、栽培環境、標高、品種、確認できた受賞記録をまとめたアーカイブです。現在477の農園の記録を確認できます。");
  add(D.text, "기존 게샤 빌리지 영상과 농장 이야기를 인스타그램에서 확인해 보세요.",
    "Watch the Gesha Village series and more farm stories on Instagram.||ゲシャビレッジの映像や農園の話をInstagramでご覧ください。");
})();
