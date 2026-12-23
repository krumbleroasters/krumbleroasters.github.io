/* i18n-extras.js — i18n-places.js(2.59MB)를 싣지 않는 페이지용 보충 사전 (2026-12-24, 모듈화 2단계)
 *
 * 2026-12-24부터 about · guide · privacy · research · research/* · competitions 페이지는
 * 농장·산지 사전(i18n-places.js 2.59MB)을 읽지 않습니다. 그런데 그 사전에만 번역이 있던
 * 바닥글 낱말 두 개('칼럼' · '이용약관')와, 커피행사달력의 주최·태그에 들어오는 낱말
 * 두 개('동서식품' · '옥션')가 이 페이지들에서도 쓰입니다. 그 네 개만 여기에 둡니다.
 *   · 게이샤 · 무산소 같은 낱말은 i18n-data.js 낱말 사전(gloss)에 이미 있어 필요 없습니다.
 *   · 새 행사에 낯선 농장·산지 이름이 들어와 EN/JA 표시가 필요해지면 여기에 추가합니다.
 * i18n.js 보다 먼저 로드해야 사전에 합쳐집니다.
 */
(function () {
  "use strict";
  var D = window.CI_I18N || (window.CI_I18N = {});
  var T = D.text || (D.text = {});
  var E = {
    /* 바닥글 메뉴 (i18n-places.js 에만 있던 것) */
    "칼럼": ["Columns", "コラム"],
    "이용약관": ["Terms of Use", "利用規約"],
    /* 커피행사달력 시드의 주최·태그 (i18n-places.js 에만 있던 것) */
    "동서식품": ["Dongsuh Foods", "ドンソ食品"],
    "옥션": ["Auctions", "オークション"]
  };
  Object.keys(E).forEach(function (k) {
    if (!T[k]) T[k] = E[k];
  });
})();
