/* sw.js — oncoffeelog.com 최소 서비스 워커
 * 홈 화면 추가(설치) 조건을 채우고, 오프라인에서도 마지막으로 본 화면을 열 수 있게 합니다.
 * 네트워크를 먼저 보고, 실패할 때만 캐시를 씁니다. (beans.json은 항상 최신을 우선)
 *
 * 보안: /api/* 와 /admin.html(/admin)은 같은 출처 GET이어도 CacheStorage에 저장하지 않고
 * 서비스 워커가 가로채지 않은 것처럼 네트워크로만 보냅니다(오프라인 캐시 폴백 포함 금지).
 * 응답에 Cache-Control: no-store / private 가 있으면 역시 캐시에 넣지 않습니다.
 */
const CACHE = "oncoffeelog-v192";
const NETWORK_ONLY_PREFIXES = ["/api/"];
const NETWORK_ONLY_PATHS = ["/api", "/admin", "/admin.html"];

function isNetworkOnly(pathname) {
  const p = String(pathname || "");
  if (NETWORK_ONLY_PATHS.indexOf(p) >= 0) return true;
  for (let i = 0; i < NETWORK_ONLY_PREFIXES.length; i++) {
    if (p.indexOf(NETWORK_ONLY_PREFIXES[i]) === 0) return true;
  }
  return false;
}

function isUncacheable(fresh) {
  if (!fresh || !fresh.ok || fresh.type !== "basic") return true;
  const cc = String((fresh.headers && fresh.headers.get("cache-control")) || "").toLowerCase();
  return cc.indexOf("no-store") >= 0 || cc.indexOf("private") >= 0;
}

const SHELL = ["/", "/index.html", "/farms.html", "/competitions.html", "/schedule.css?v=20261210a", "/coffee-schedule-seed.json", "/process-data.js?v=20261209a", "/shared/core.js?v=20261224a", "/shared/i18n-growth.js?v=20261224a", "/shared/ig-cta.js?v=20261224a", "/site.css?v=20261205d", "/site-tools.css?v=20261205a", "/site-tools.js?v=20261209a", "/app-shell.css?v=20261209e", "/app-shell.js?v=20261210a", "/i18n-qr.js?v=20261209a", "/site-notice.js?v=20261130a", "/site-config.json", "/i18n-data.js?v=20261215a", "/i18n-pages.js?v=20261209a", "/i18n-places.js?v=20261216c", "/i18n-research-nav.js?v=20261201a", "/i18n-competitions.js?v=20261210a", "/i18n-extras.js?v=20261224a", "/i18n.js?v=20261205a", "/photos.js?v=20261215a", "/qrcode.min.js?v=20261122e", "/qr-tools.js?v=20261205a", "/story-map-land.js?v=20261126a", "/story-card.js?v=20261127a", "/log.html", "/passport-card.js?v=20261208b", "/passport-map-data.js?v=20261208a", "/research.html", "/importers.html", "/hotissues.html", "/qr.html", "/places-lite.json", "/research.js?v=20261202a", "/i18n-research.js?v=20261209a", "/llms.txt", "/icon-192.png", "/favicon.ico", "/assets/ocl-mark-64.png", "/assets/ocl-fav-32.png", "/v2-preview.css?v=20261208b", "/v2-preview.js?v=20261209b"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      /* 캐시 이름을 올릴 때마다 구 캐시를 통째로 버립니다(혹시 저장된 /api/* 응답 포함). */
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      /* 남은 캐시 안에 /api/* · /admin.html 항목이 있으면 한 번 더 지웁니다. */
      .then(() => caches.open(CACHE))
      .then((cache) => {
        if (!cache.keys) return null;
        return cache.keys()
          .then((reqs) => Promise.all(
            reqs.filter((r) => {
              try { return isNetworkOnly(new URL(r.url).pathname); } catch (e) { return false; }
            }).map((r) => cache.delete(r))
          ))
          .catch(() => null);
      })
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  /* /api/* · /admin.html · /admin → 서비스 워커가 관여하지 않고 네트워크로만 보냅니다.
     (캐시 저장도, 오프라인 캐시 폴백도 하지 않습니다.) */
  if (isNetworkOnly(url.pathname)) return;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(req, { credentials: "same-origin" });
      if (!isUncacheable(fresh)) {
        const cache = await caches.open(CACHE);
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch (err) {
      const cached = await caches.match(req);
      if (cached) return cached;
      if (req.mode === "navigate") {
        const shell = await caches.match("/index.html");
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
