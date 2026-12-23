/* shared/core.js — 온커피로그 공용 코어 유틸 (2026-12-24, 모듈화 2단계)
 *
 * 각 페이지 스크립트에 흩어져 있던 HTML 이스케이프(esc) 10중 정의를 한 곳으로 모읍니다.
 * 이 파일은 다른 공용 스크립트보다 먼저(모든 페이지 <head>의 gtag 블록 바로 뒤) 로드합니다.
 *
 *   window.OCL.escapeHtml(value)   HTML 본문·속성값 공용 이스케이프 (& < > " ')
 *                                  — 기존 각 파일의 esc() 와 같은 규칙·같은 출력입니다.
 *   window.OCL.escapeAttr(value)   escapeHtml 의 별칭(속성 문맥임을 드러낼 때)
 *   window.OCL.sanitizeUrl(value, opts)
 *                                  href·src 로 쓸 주소 검증.
 *                                  · 기본: http:// · https:// 절대 주소만 통과(정규화된 href 반환).
 *                                    javascript: · data: · vbscript: 등은 ""(빈 문자열).
 *                                  · opts.allowRelative === true: 사이트 내 상대 경로
 *                                    ("/path", "?q", "#hash")도 허용. "//host"(프로토콜 상대)는 거부.
 *
 * ※ 관리자 화면(admin.html)은 외부 스크립트 없는 단일 파일로 두는 것이 보안 경계라
 *   이 파일을 쓰지 않고 자체 esc() 를 그대로 유지합니다.
 */
(function () {
  "use strict";
  var OCL = window.OCL || (window.OCL = {});
  if (OCL.escapeHtml && OCL.sanitizeUrl) return;

  var MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return MAP[c]; });
  }

  function sanitizeUrl(value, opts) {
    var raw = String(value == null ? "" : value).trim();
    if (!raw) return "";
    if (opts && opts.allowRelative === true) {
      if (raw.charAt(0) === "/" && raw.charAt(1) !== "/" && raw.charAt(1) !== "\\") return raw;
      if (raw.charAt(0) === "?" || raw.charAt(0) === "#") return raw;
    }
    try {
      var u = new URL(raw);
      return (u.protocol === "http:" || u.protocol === "https:") ? u.href : "";
    } catch (e) {
      return "";
    }
  }

  OCL.escapeHtml = escapeHtml;
  OCL.escapeAttr = escapeHtml;
  OCL.sanitizeUrl = sanitizeUrl;
  OCL.version = "20261224a";
})();
