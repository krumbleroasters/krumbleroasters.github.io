/**
 * 온커피로그 마스터 관리자 API — Cloudflare Pages Functions
 *
 *   GET  /api/admin                      → 상태(설정 여부·로그인 여부)
 *   GET  /api/admin?action=config        → site-config.json 읽기
 *   GET  /api/admin?action=competitions  → competitions.html 목록 + competitions-extra.json
 *   GET  /api/admin?action=places&q=...  → beans.json 산지·농장 검색
 *   GET  /api/admin?action=place&id=...  → 산지·농장 하나 + 적용 중인 수정
 *   GET  /api/admin?action=coffee_events → 커피행사달력(D1 coffee_events) 전체 목록
 *   POST /api/admin  {action:"login"|"logout"|"config"|"competitions"|"place"|"place-clear"
 *                     |"coffee_event_status"|"coffee_event_create"|"coffee_event_update"}
 *
 * 비밀값은 모두 Cloudflare Pages 환경변수(context.env)에서만 읽습니다.
 * ADMIN_PASSWORD 또는 ADMIN_PASSWORD_HASH, GITHUB_TOKEN, (선택) SESSION_SECRET
 * 이 파일에는 어떤 비밀값도 들어 있지 않습니다. 저장소에 커밋해도 안전합니다.
 *
 * 세션 서명 키: SESSION_SECRET(16자 이상)이 있으면 그것을, 없으면 ADMIN_PASSWORD(_HASH)에서
 * 파생한 키를 씁니다. 쿠키 payload 에는 서명 키 식별자(kid)와 세션 버전(tv)이 들어가고,
 * 인증할 때마다 D1 admin_meta 의 현재 session_version 과 비교합니다.
 *   · 환경변수 비밀번호가 바뀌면 password_fingerprint 불일치를 감지해 session_version 을 올려
 *     기존 세션을 모두 무효화합니다.
 *   · 로그아웃하면 session_version 을 올려 서버 쪽에서도 세션을 폐기합니다(전체 세션 폐기).
 *   · POST 는 Origin(또는 Sec-Fetch-Site: same-origin + Referer) 정확 일치 + JSON Content-Type +
 *     세션에 묶인 X-CSRF-Token 을 모두 만족해야 합니다.
 *   · 이전 형식(v:1, kid·tv 없음) 쿠키와 비밀번호 파생 키로 서명된 옛 쿠키는 받지 않습니다.
 *     SESSION_SECRET 을 처음 켤 때·이 보안 패치 배포 때 한 번 다시 로그인하면 됩니다.
 *
 * 로그인 시도 제한: IP 해시 기준 10분에 8회. D1(env.DB) 테이블 admin_login_attempts 에
 * 남겨 Worker가 재시작돼도 유지하고, D1 이 없거나 오류가 나면 인메모리 기록으로 계속합니다.
 * 테이블은 처음 쓸 때 CREATE TABLE IF NOT EXISTS 로 스스로 만듭니다(별도 마이그레이션 불필요).
 */

import {
  dbReady,
  rowToEvent,
  validateEventInput,
  insertEvent,
  STATUSES as EVENT_STATUSES
} from "./coffee-events.js";

const COOKIE_NAME = "ci_admin";
const HOURS_SESSION = 12;
const HOURS_REMEMBER = 24 * 30;
const MAX_BODY_BYTES = 512 * 1024;
const SESSION_VERSION = 2;           // 쿠키 payload 형식 버전(v:1 이전 쿠키는 받지 않음)
const META_TABLE = "admin_meta";     // D1: 세션 버전(session_version)·비밀번호 지문(password_fingerprint)
const TV_KEY = "session_version";
const PW_FP_KEY = "password_fingerprint";

const DEFAULT_REPO = "krumbleroasters/krumbleroasters.github.io";
const DEFAULT_BRANCH = "main";

/* ────────────────────────── 응답 도우미 ────────────────────────── */

const NO_STORE = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer"
};

function json(obj, status = 200, extraHeaders) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: Object.assign({}, NO_STORE, extraHeaders || {})
  });
}

function fail(code, message, status = 400, extra) {
  return json(Object.assign({ ok: false, code, message }, extra || {}), status);
}

/* 구조화 보안 로그(2026-12-24, 보안 Top 5) — 비밀번호·쿠키·토큰·IP 원문은 절대 남기지 않습니다. */
function auditLog(event, fields) {
  try {
    console.warn(JSON.stringify(Object.assign({ ts: new Date().toISOString(), level: "warn", api: "admin", event }, fields || {})));
  } catch (e) {
    /* 로그 직렬화 실패가 응답을 깨지 않게 */
  }
}

/* ────────────────────────── 암호 도우미 ────────────────────────── */

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes) {
  const b = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64FromText(text) {
  const bytes = enc.encode(String(text));
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function textFromB64(b64) {
  const clean = String(b64 || "").replace(/[\r\n\t ]/g, "");
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return dec.decode(bytes);
}

function safeEqual(a, b) {
  const x = String(a == null ? "" : a);
  const y = String(b == null ? "" : b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) {
    diff |= (x.charCodeAt(i % (x.length || 1)) || 0) ^ (y.charCodeAt(i % (y.length || 1)) || 0);
  }
  return diff === 0;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(String(data)));
  return b64url(sig);
}

function sessionSecretSource(env) {
  const direct = env && env.SESSION_SECRET ? String(env.SESSION_SECRET) : "";
  return direct.length >= 16 ? "env" : "password";
}

function sessionSecret(env) {
  const direct = env && env.SESSION_SECRET ? String(env.SESSION_SECRET) : "";
  if (direct.length >= 16) return "s1:" + direct;
  // SESSION_SECRET가 없거나 16자 미만이면 비밀번호(또는 해시)에서 파생합니다.
  const base = (env && (env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD)) || "";
  return "d1:oncoffeelog-admin-session:" + String(base);
}

const KID_CACHE = new Map();

/**
 * 서명 키 식별자(kid) — 쿠키 payload 에 함께 담고 검증할 때 현재 키의 kid 와 비교합니다.
 * 키 회전(SESSION_SECRET 켜기·교체, 비밀번호 파생 키 변경) 시 값이 달라져 옛 쿠키가 거부됩니다.
 * 비밀값 원문이 드러나지 않도록 키 재료의 SHA-256 지문 앞 12자리만 씁니다.
 */
async function sessionKeyId(env) {
  const material = sessionSecret(env);
  const hit = KID_CACHE.get(material);
  if (hit) return hit;
  const digest = await crypto.subtle.digest("SHA-256", enc.encode("oncoffeelog-session-kid-v1:" + material));
  const hex = Array.from(new Uint8Array(digest)).slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
  const kid = (sessionSecretSource(env) === "env" ? "e" : "p") + "-" + hex;
  if (KID_CACHE.size > 20) KID_CACHE.clear();
  KID_CACHE.set(material, kid);
  return kid;
}

async function passwordOk(env, input) {
  const pass = String(input || "");
  if (!pass) return false;
  const hash = env && env.ADMIN_PASSWORD_HASH ? String(env.ADMIN_PASSWORD_HASH) : "";
  if (hash) {
    const parts = hash.split("$");
    if (parts.length >= 5 && parts[0] === "pbkdf2") {
      const algo = parts[1] || "sha256";
      const iter = parseInt(parts[2], 10) || 100000;
      const salt = unb64url(parts[3]);
      const expect = parts[4];
      if (algo.toLowerCase() !== "sha256") return false;
      const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
      const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations: Math.min(Math.max(iter, 10000), 1000000) },
        key,
        256
      );
      return safeEqual(b64url(bits), expect);
    }
    return false;
  }
  if (env && env.ADMIN_PASSWORD) return safeEqual(pass, String(env.ADMIN_PASSWORD));
  return false;
}

/* ────────────────────────── 세션 쿠키 ────────────────────────── */

function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  const parts = raw.split(";");
  for (const part of parts) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

function cookieParts(raw) {
  const dot = String(raw || "").lastIndexOf(".");
  if (dot <= 0) return null;
  return { payload: raw.slice(0, dot), sig: raw.slice(dot + 1) };
}

/** 세션 쿠키 payload 에 묶인 CSRF 토큰(X-CSRF-Token). 로그인마다 payload 가 새로워집니다. */
async function csrfTokenFor(env, payload) {
  return hmac(sessionSecret(env), "csrf-v1:" + String(payload || ""));
}

async function makeSession(env, hours, tv) {
  const now = Date.now();
  const data = {
    u: "admin",
    v: SESSION_VERSION,
    kid: await sessionKeyId(env),
    tv: Number(tv) || 1,
    iat: now,
    exp: now + hours * 3600 * 1000,
    n: b64url(crypto.getRandomValues(new Uint8Array(12)))
  };
  const payload = b64url(enc.encode(JSON.stringify(data)));
  const sig = await hmac(sessionSecret(env), payload);
  return payload + "." + sig;
}

function sessionCookie(value, maxAgeSeconds, secure) {
  const bits = [
    COOKIE_NAME + "=" + encodeURIComponent(value),
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=" + Math.max(0, Math.round(maxAgeSeconds))
  ];
  if (secure) bits.push("Secure");
  return bits.join("; ");
}

/** 서명·만료·kid 를 확인하고 D1 의 현재 세션 버전(tv)과 대조합니다. 통과하면 { session, payload }. */
async function readSession(env, request) {
  const raw = getCookie(request, COOKIE_NAME);
  if (!raw) return null;
  const parts = cookieParts(raw);
  if (!parts) return null;
  const expected = await hmac(sessionSecret(env), parts.payload);
  if (!safeEqual(parts.sig, expected)) return null;
  let data;
  try {
    data = JSON.parse(dec.decode(unb64url(parts.payload)));
  } catch (e) {
    return null;
  }
  if (!data || data.u !== "admin" || data.v !== SESSION_VERSION) return null;
  if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
  if (!Number.isInteger(data.tv) || data.tv < 1) return null;
  if (data.kid !== (await sessionKeyId(env))) return null;
  const state = await syncSessionState(env);
  if (state.source === "d1") {
    /* D1 의 현재 세션 버전과 정확히 같아야 합니다(비밀번호 변경·로그아웃 시 올라감). */
    if (state.tv !== data.tv) return null;
  } else if (state.revokedBelow && data.tv < state.revokedBelow) {
    /* D1 을 못 쓸 때: 이 인스턴스에서 폐기한 버전보다 오래된 쿠키는 거부합니다.
       새 인스턴스는 D1 이 없으면 지난 폐기 기록을 모르므로, 막히지 않도록 통과시킵니다. */
    return null;
  }
  return { session: data, payload: parts.payload };
}

/* ────────────────────────── 세션 버전·비밀번호 지문 (D1 admin_meta) ────────────────────────── */

/** D1 을 쓸 수 없을 때만 쓰는 인메모리 대체 버전(인스턴스 안에서만 유효). */
let MEM_TV = 1;
let MEM_REVOKED_BELOW = 0;

let META_TABLE_READY = null;

/** admin_meta 테이블을 한 번만 준비합니다. 실패하면 기억해 두지 않고 다음번에 다시 시도합니다. */
function ensureMetaTable(env) {
  if (!dbReady(env)) return Promise.resolve(false);
  if (!META_TABLE_READY) {
    try {
      META_TABLE_READY = env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS ${META_TABLE} (
           key        TEXT PRIMARY KEY,
           value      TEXT NOT NULL,
           updated_at INTEGER NOT NULL
         )`
      )
        .run()
        .then(() => true)
        .catch((err) => {
          console.error("admin meta table", err && err.message ? err.message : err);
          META_TABLE_READY = null;
          return false;
        });
    } catch (err) {
      console.error("admin meta table (sync)", err && err.message ? err.message : err);
      return Promise.resolve(false);
    }
  }
  return META_TABLE_READY;
}

/** session_version · password_fingerprint 를 읽습니다. D1 을 못 쓰면 null. */
async function metaRead(env) {
  if (!(await ensureMetaTable(env))) return null;
  try {
    const res = await env.DB.prepare(`SELECT key, value FROM ${META_TABLE} WHERE key IN (?, ?)`)
      .bind(TV_KEY, PW_FP_KEY)
      .all();
    const out = {};
    for (const row of (res && res.results) || []) out[String(row.key)] = String(row.value);
    return out;
  } catch (err) {
    console.error("admin meta read", err && err.message ? err.message : err);
    return null;
  }
}

async function metaWrite(env, key, value) {
  if (!(await ensureMetaTable(env))) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ${META_TABLE} (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
      .bind(key, String(value), Date.now())
      .run();
    return true;
  } catch (err) {
    console.error("admin meta write", err && err.message ? err.message : err);
    return false;
  }
}

/** ADMIN_PASSWORD(_HASH) 지문 — 비밀번호 원문을 저장하지 않도록 서명 키로 HMAC 합니다. */
async function passwordFingerprint(env) {
  const base = String((env && (env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD)) || "");
  return hmac(sessionSecret(env), "oncoffeelog-pwfp-v1:" + base);
}

/**
 * 현재 세션 버전(tv)을 구하고, 그 사이 환경변수 비밀번호가 바뀌었으면 버전을 올려
 * 기존 세션을 즉시 무효화합니다. D1 이 없으면 인메모리 버전으로 대체합니다.
 */
async function syncSessionState(env) {
  const fp = await passwordFingerprint(env);
  const meta = await metaRead(env);
  if (!meta) return { tv: MEM_TV, source: "memory", revokedBelow: MEM_REVOKED_BELOW };

  let tv = parseInt(meta[TV_KEY], 10);
  const hasTv = Number.isInteger(tv) && tv >= 1;
  if (!hasTv) tv = 1;
  const storedFp = meta[PW_FP_KEY] || "";

  if (!storedFp) {
    /* 처음 쓰는 DB(또는 이 기능을 켠 첫 요청): 지금 비밀번호를 지문으로 남깁니다. 기존 세션은 유지됩니다. */
    if (!hasTv) await metaWrite(env, TV_KEY, "1");
    await metaWrite(env, PW_FP_KEY, fp);
  } else if (storedFp !== fp) {
    /* 비밀번호가 바뀜 → 버전 +1. 버전 저장에 성공했을 때만 지문을 갱신해, 실패하면 다음 요청에 다시 시도합니다. */
    const next = tv + 1;
    if (await metaWrite(env, TV_KEY, String(next))) {
      tv = next;
      await metaWrite(env, PW_FP_KEY, fp);
      console.log("admin session_version bumped to " + tv + " (password changed)");
    }
  } else if (!hasTv) {
    await metaWrite(env, TV_KEY, String(tv));
  }

  MEM_TV = tv;
  MEM_REVOKED_BELOW = 0;
  return { tv, source: "d1" };
}

/** 로그아웃 등 서버 쪽 전체 세션 폐기 — 버전을 1 올려 지금까지 발급한 관리자 쿠키를 모두 무효화합니다. */
async function bumpSessionVersion(env) {
  const meta = await metaRead(env);
  if (!meta) {
    MEM_TV += 1;
    MEM_REVOKED_BELOW = MEM_TV;
    return MEM_TV;
  }
  let tv = parseInt(meta[TV_KEY], 10);
  if (!Number.isInteger(tv) || tv < 1) tv = 1;
  const next = tv + 1;
  const ok = await metaWrite(env, TV_KEY, String(next));
  MEM_TV = ok ? next : MEM_TV + 1;
  MEM_REVOKED_BELOW = 0;
  return MEM_TV;
}

/* ────────────────────────── 환경변수 ────────────────────────── */

function missingEnv(env) {
  const missing = [];
  if (!(env && (env.ADMIN_PASSWORD || env.ADMIN_PASSWORD_HASH))) missing.push("ADMIN_PASSWORD");
  if (!(env && env.GITHUB_TOKEN)) missing.push("GITHUB_TOKEN");
  return missing;
}

const ENV_HELP =
  "Cloudflare Pages 환경변수(ADMIN_PASSWORD, GITHUB_TOKEN) 설정이 필요합니다. " +
  "Cloudflare 대시보드 → Workers & Pages → oncoffeelog → Settings → Variables and Secrets 에서 " +
  "ADMIN_PASSWORD(마스터 비밀번호), GITHUB_TOKEN(저장소 Contents 읽기·쓰기 권한)을 추가하고 다시 배포해 주세요.";

function repoOf(env) {
  return (env && env.GITHUB_REPO) || DEFAULT_REPO;
}
function branchOf(env) {
  return (env && env.GITHUB_BRANCH) || DEFAULT_BRANCH;
}

/* ────────────────────────── GitHub ────────────────────────── */

class ApiError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function ghHeaders(env) {
  const h = {
    accept: "application/vnd.github+json",
    "user-agent": "oncoffeelog-admin",
    "x-github-api-version": "2022-11-28"
  };
  if (env && env.GITHUB_TOKEN) h.authorization = "Bearer " + env.GITHUB_TOKEN;
  return h;
}

async function readRepoFile(env, path) {
  const repo = repoOf(env);
  const branch = branchOf(env);
  const url = `https://api.github.com/repos/${repo}/contents/${encodeURI(path)}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: ghHeaders(env) });
  if (res.status === 404) return { missing: true, sha: null, text: null };
  if (res.status === 401 || res.status === 403) {
    throw new ApiError(
      "github_auth",
      "GitHub 토큰이 거부되었습니다(GITHUB_TOKEN 권한·만료 확인 필요).",
      502
    );
  }
  if (!res.ok) throw new ApiError("github_read", "GitHub 파일을 읽지 못했습니다(HTTP " + res.status + ").", 502);
  let meta;
  try {
    meta = await res.json();
  } catch (e) {
    throw new ApiError("github_read", "GitHub 응답을 해석하지 못했습니다.", 502);
  }
  let text = "";
  if (meta && meta.encoding === "base64" && meta.content) {
    text = textFromB64(meta.content);
  } else {
    // 1MB가 넘는 파일은 Contents API가 본문을 주지 않으므로 원본(raw)으로 읽습니다.
    const raw = await fetch(
      `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(branch)}/${encodeURI(path)}`,
      { headers: ghHeaders(env) }
    );
    if (!raw.ok) throw new ApiError("github_read", "GitHub 원본을 읽지 못했습니다(HTTP " + raw.status + ").", 502);
    text = await raw.text();
  }
  return { missing: false, sha: meta && meta.sha ? meta.sha : null, text };
}

async function writeRepoFile(env, path, text, message, sha) {
  const repo = repoOf(env);
  const branch = branchOf(env);
  const body = { message, content: b64FromText(text), branch };
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${encodeURI(path)}`, {
    method: "PUT",
    headers: Object.assign({ "content-type": "application/json" }, ghHeaders(env)),
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j && j.message ? " — " + j.message : "";
    } catch (e) {}
    throw new ApiError(
      "github_write",
      "GitHub 저장에 실패했습니다(HTTP " + res.status + ")" + detail,
      res.status === 401 || res.status === 403 || res.status === 404 || res.status === 409 ? 502 : 502
    );
  }
  let out = {};
  try {
    out = await res.json();
  } catch (e) {}
  return {
    commit: out && out.commit ? out.commit.sha : null,
    url: out && out.commit ? out.commit.html_url || null : null
  };
}

async function readJsonFile(env, path, fallback) {
  const file = await readRepoFile(env, path);
  if (file.missing || !file.text) return { data: fallback, sha: file.sha, missing: true };
  try {
    return { data: JSON.parse(file.text), sha: file.sha, missing: false };
  } catch (e) {
    throw new ApiError("bad_json", path + " 파일이 올바른 JSON이 아닙니다.", 502);
  }
}

/* ────────────────────────── 값 정리 ────────────────────────── */

function s(value, max) {
  return String(value == null ? "" : value).replace(/\s+$/g, "").slice(0, max);
}

function cleanUrl(value) {
  const v = s(value, 500).trim();
  if (!v) return "";
  if (/^\/(?!\/)/.test(v)) return v;
  if (/^https?:\/\/[^\s]+$/i.test(v)) return v;
  return "";
}

function cleanI18n(value, fallbackKo) {
  const src = value && typeof value === "object" ? value : {};
  const ko = s(src.ko != null ? src.ko : fallbackKo || "", 300);
  return {
    ko,
    en: s(src.en, 300),
    ja: s(src.ja, 300)
  };
}

const CONFIG_DEFAULT = {
  banner: { on: false, text: { ko: "", en: "", ja: "" }, link: { label: "", url: "" }, tone: "info" },
  site: { ledeSub: { ko: "", en: "", ja: "" } },
  updatedAt: null
};

function cleanConfig(input) {
  const src = input && typeof input === "object" ? input : {};
  const banner = src.banner && typeof src.banner === "object" ? src.banner : {};
  const site = src.site && typeof src.site === "object" ? src.site : {};
  const tone = ["info", "warn", "promo"].indexOf(banner.tone) >= 0 ? banner.tone : "info";
  return {
    banner: {
      on: banner.on === true,
      text: cleanI18n(banner.text),
      link: {
        label: s(banner.link && banner.link.label, 40),
        url: cleanUrl(banner.link && banner.link.url)
      },
      tone
    },
    site: { ledeSub: cleanI18n(site.ledeSub) },
    updatedAt: new Date().toISOString()
  };
}

const EXTRA_DEFAULT = { updates: {}, add: [], updatedAt: null };
const CATS = ["roast", "barista", "brew", "cup", "latte", "natl"];
const WAYS = ["onsite", "bean", "national"];

function cleanCompetitionExtra(input) {
  const src = input && typeof input === "object" ? input : {};
  const updatesIn = src.updates && typeof src.updates === "object" ? src.updates : {};
  const updates = {};
  let n = 0;
  for (const key of Object.keys(updatesIn)) {
    if (n++ > 500) break;
    const id = s(key, 60);
    if (!id) continue;
    const u = updatesIn[key] && typeof updatesIn[key] === "object" ? updatesIn[key] : {};
    const one = {};
    if (u.ev != null) one.ev = s(u.ev, 80);
    if (u.reg != null) one.reg = s(u.reg, 80);
    if (u.note != null) one.note = s(u.note, 200);
    if (u.cancelled != null) one.cancelled = u.cancelled === true;
    if (Object.keys(one).length) updates[id] = one;
  }
  const addIn = Array.isArray(src.add) ? src.add : [];
  const add = [];
  for (const raw of addIn.slice(0, 200)) {
    if (!raw || typeof raw !== "object") continue;
    const id = s(raw.id, 60) || "admin-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const nm = Array.isArray(raw.nm) ? raw.nm : [raw.name || ""];
    const ko = s(nm[0], 120);
    if (!ko) continue;
    const cat = (Array.isArray(raw.cat) ? raw.cat : []).filter((c) => CATS.indexOf(c) >= 0).slice(0, 4);
    add.push({
      id,
      nm: [ko, s(nm[1], 120) || ko, s(nm[2], 120) || s(nm[1], 120) || ko],
      ev: s(raw.ev, 80),
      reg: s(raw.reg, 80),
      cat: cat.length ? cat : ["roast"],
      way: WAYS.indexOf(raw.way) >= 0 ? raw.way : "onsite",
      o: [s(raw.org, 60)].filter(Boolean),
      p: s(raw.place, 60),
      href: cleanUrl(raw.href),
      note: s(raw.note, 200)
    });
  }
  return { updates, add, updatedAt: new Date().toISOString() };
}

const PLACE_FIELDS = {
  story: 4000,
  flavorProfile: 400,
  elevation: 300,
  varieties: 400,
  processes: 300,
  harvest: 300,
  terroir: 400,
  trend: 600,
  notice: 400
};

function cleanPlaceOverride(input) {
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  for (const k of Object.keys(PLACE_FIELDS)) {
    if (src[k] == null) continue;
    const v = s(src[k], PLACE_FIELDS[k]);
    if (v) out[k] = v;
  }
  return out;
}

/* ────────────────────────── competitions.html 해석 ────────────────────────── */

function scanBalanced(text, startIdx, open, close) {
  let depth = 0;
  let quote = "";
  let i = startIdx;
  while (i < text.length) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) quote = "";
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      i++;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i);
      i = nl < 0 ? text.length : nl + 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const endc = text.indexOf("*/", i + 2);
      i = endc < 0 ? text.length : endc + 2;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function arrayItems(chunk, name) {
  const re = new RegExp("(?:^|[\\s,{])" + name + "\\s*:\\s*\\[");
  const m = re.exec(chunk);
  if (!m) return [];
  const openIdx = m.index + m[0].length - 1;
  const closeIdx = scanBalanced(chunk, openIdx, "[", "]");
  if (closeIdx < 0) return [];
  const body = chunk.slice(openIdx + 1, closeIdx);
  const out = [];
  let buf = "";
  let quote = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === "\\") {
        buf += ch + (body[i + 1] || "");
        i++;
        continue;
      }
      if (ch === quote) quote = "";
      buf += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === ",") {
      out.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out.map((x) => x.replace(/^["'`]|["'`]$/g, "").trim()).filter(Boolean);
}

function stringField(chunk, name) {
  const re = new RegExp("(?:^|[\\s,{])" + name + "\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
  const m = re.exec(chunk);
  return m ? m[1].replace(/\\"/g, '"').replace(/\\\\/g, "\\") : "";
}

function parseCompetitions(html) {
  const marker = html.indexOf("var DATA = [");
  if (marker < 0) return [];
  const openIdx = html.indexOf("[", marker);
  const closeIdx = scanBalanced(html, openIdx, "[", "]");
  if (closeIdx < 0) return [];
  const body = html.slice(openIdx + 1, closeIdx);
  const items = [];
  let i = 0;
  while (i < body.length) {
    const start = body.indexOf("{", i);
    if (start < 0) break;
    const end = scanBalanced(body, start, "{", "}");
    if (end < 0) break;
    const chunk = body.slice(start, end + 1);
    const id = stringField(chunk, "id");
    if (id) {
      const nm = arrayItems(chunk, "nm");
      const cat = arrayItems(chunk, "cat");
      const mon = arrayItems(chunk, "mon").map((x) => parseInt(x, 10)).filter((x) => x >= 1 && x <= 12);
      const org = arrayItems(chunk, "o");
      let place = stringField(chunk, "p");
      if (!place) {
        const pArr = arrayItems(chunk, "p");
        place = pArr.length ? pArr[0] : "";
      }
      let reg = stringField(chunk, "reg");
      if (!reg) {
        const regArr = arrayItems(chunk, "reg");
        reg = regArr.length ? regArr[0] : "";
      }
      items.push({
        id,
        nm: nm.length ? nm : [id, id, id],
        ev: stringField(chunk, "ev"),
        reg,
        cat,
        mon,
        way: stringField(chunk, "way"),
        grade: stringField(chunk, "grade"),
        org,
        place,
        href: stringField(chunk, "href"),
        note: stringField(chunk, "note")
      });
    }
    i = end + 1;
  }
  return items;
}

function applyExtra(items, extra) {
  const updates = (extra && extra.updates) || {};
  const out = items.map((it) => {
    const u = updates[it.id];
    if (!u) return Object.assign({}, it, { overridden: false });
    const merged = Object.assign({}, it, {
      ev: u.ev != null ? u.ev : it.ev,
      reg: u.reg != null ? u.reg : it.reg,
      adminNote: u.note || "",
      cancelled: u.cancelled === true,
      overridden: true
    });
    return merged;
  });
  const existing = new Set(out.map((x) => x.id));
  for (const add of (extra && extra.add) || []) {
    if (existing.has(add.id)) continue;
    out.push({
      id: add.id,
      nm: add.nm || [add.id],
      ev: add.ev,
      reg: add.reg,
      cat: add.cat || [],
      mon: monthsFromEv(add.ev),
      way: add.way,
      grade: "official",
      org: add.o || [],
      place: add.p || "",
      href: add.href || "",
      note: add.note || "",
      added: true
    });
  }
  return out;
}

function monthsFromEv(ev) {
  const out = [];
  const re = /(\d{4})\.(\d{1,2})(?:\.(\d{1,2}))?(?:\s*[–~-]\s*(?:(\d{4})\.)?(\d{1,2})(?:\.(\d{1,2}))?)?/g;
  let m;
  while ((m = re.exec(String(ev || "")))) {
    const a = parseInt(m[2], 10);
    const b = m[5] ? parseInt(m[5], 10) : a;
    if (a >= 1 && a <= 12 && out.indexOf(a) < 0) out.push(a);
    if (b >= 1 && b <= 12 && out.indexOf(b) < 0) out.push(b);
  }
  return out.sort((x, y) => x - y);
}

/* ────────────────────────── beans.json (산지·농장) ────────────────────────── */

let BEANS_CACHE = { at: 0, data: null };

async function loadBeans(env) {
  const now = Date.now();
  if (BEANS_CACHE.data && now - BEANS_CACHE.at < 5 * 60 * 1000) return BEANS_CACHE.data;
  const file = await readRepoFile(env, "beans.json");
  if (file.missing || !file.text) throw new ApiError("beans_missing", "beans.json을 찾지 못했습니다.", 502);
  let data;
  try {
    data = JSON.parse(file.text);
  } catch (e) {
    throw new ApiError("beans_bad_json", "beans.json을 해석하지 못했습니다.", 502);
  }
  BEANS_CACHE = { at: now, data };
  return data;
}

function placeSearch(data, q) {
  const needle = String(q || "").trim().toLowerCase();
  const places = (data && data.places) || [];
  if (!needle) {
    return places
      .filter((p) => p.kind === "farm")
      .slice(0, 30)
      .map(compactPlace);
  }
  const toks = needle.split(/\s+/).filter(Boolean);
  const out = [];
  for (const p of places) {
    const hay = [p.name, p.nameEn, p.nameJa, p.country, (p.alias || []).join(" ")].filter(Boolean).join(" ").toLowerCase();
    let ok = true;
    for (const t of toks) if (hay.indexOf(t) < 0) { ok = false; break; }
    if (ok) out.push(p);
    if (out.length >= 40) break;
  }
  return out.map(compactPlace);
}

function compactPlace(p) {
  return {
    id: p.id,
    name: p.name,
    nameEn: p.nameEn || "",
    country: p.country || "",
    kind: p.kind || "",
    precision: p.precision || "",
    beanCount: p.beanCount || 0
  };
}

function placeDetail(data, id) {
  const places = (data && data.places) || [];
  const p = places.find((x) => x.id === id);
  if (!p) return null;
  return {
    id: p.id,
    name: p.name,
    nameEn: p.nameEn || "",
    country: p.country || "",
    kind: p.kind || "",
    precision: p.precision || "",
    beanCount: p.beanCount || 0,
    story: p.story || "",
    flavorProfile: p.flavorProfile || "",
    elevation: p.elevation || "",
    varieties: p.varieties || "",
    processes: p.processes || "",
    harvest: p.harvest || "",
    terroir: p.terroir || "",
    trend: p.trend || ""
  };
}

/* ────────────────────────── 커피행사달력(D1) 도우미 ────────────────────────── */

/** 검수 대기 → 승인 → 반려 순으로, 같은 상태에서는 최신 시작일이 위로 옵니다. */
async function listAllEvents(env) {
  const res = await env.DB.prepare(
    `SELECT * FROM coffee_events
      ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
               start_date DESC, created_at DESC`
  ).all();
  const rows = (res && res.results) || [];
  return rows.map(rowToEvent);
}

async function eventCounts(env) {
  const out = { pending: 0, approved: 0, rejected: 0, total: 0 };
  try {
    const res = await env.DB.prepare(
      `SELECT status, COUNT(*) AS n FROM coffee_events GROUP BY status`
    ).all();
    for (const row of (res && res.results) || []) {
      const key = String(row.status || "");
      const n = Number(row.n || 0);
      if (key in out) out[key] = n;
      out.total += n;
    }
  } catch (e) {
    /* 집계 실패는 화면을 막지 않습니다 */
  }
  return out;
}

/* ────────────────────────── 본체 ────────────────────────── */

async function bodyJson(request) {
  const len = parseInt(request.headers.get("content-length") || "0", 10);
  if (len && len > MAX_BODY_BYTES) throw new ApiError("too_large", "요청이 너무 큽니다.", 413);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new ApiError("too_large", "요청이 너무 큽니다.", 413);
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ApiError("bad_body", "요청 본문이 올바른 JSON이 아닙니다.", 400);
  }
}

/* ────────────────────────── POST 출처·Content-Type 검증 ────────────────────────── */

/**
 * 상태를 바꾸는 POST 는 같은 출처(관리자 화면)에서만 받습니다.
 *  · Origin 이 있으면 요청 URL 의 origin 과 정확히 같아야 합니다.
 *  · Sec-Fetch-Site 가 있으면 same-origin 만 허용합니다(none · same-site · cross-site 거부).
 *  · Origin 이 빠진 경우는 Sec-Fetch-Site: same-origin 과 같은 출처 Referer 가 둘 다 있을 때만 통과합니다.
 *    (브라우저의 같은 출처 fetch 는 POST 에 Origin 을 붙입니다. 셋 다 없는 스크립트·도구 요청은 거부합니다.)
 */
function checkPostSource(request, url) {
  const origin = request.headers.get("origin");
  const fetchSite = String(request.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin") {
    return { ok: false, code: "bad_fetch_site", message: "허용되지 않은 출처(Sec-Fetch-Site)에서의 요청입니다." };
  }
  if (origin) {
    if (origin !== url.origin) {
      return { ok: false, code: "bad_origin", message: "허용되지 않은 출처에서의 요청입니다." };
    }
    return { ok: true };
  }
  if (fetchSite === "same-origin" && sameOriginReferer(request, url)) return { ok: true };
  return { ok: false, code: "missing_origin", message: "출처(Origin) 정보가 없는 요청은 허용하지 않습니다." };
}

function sameOriginReferer(request, url) {
  const ref = request.headers.get("referer") || "";
  if (!ref) return false;
  try {
    return new URL(ref).origin === url.origin;
  } catch (e) {
    return false;
  }
}

function isJsonContentType(request) {
  const ct = String(request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  return ct === "application/json";
}

/* ────────────────────────── 로그인 시도 제한 ────────────────────────── */

const LOGIN_TABLE = "admin_login_attempts";
const LOGIN_WINDOW_MS = 10 * 60 * 1000; // 10분
const LOGIN_MAX = 8; // 창당 최대 8회 실패
const LOGIN_SALT = "oncoffeelog-admin-login-v1";

/** D1 테이블을 한 번만 준비합니다. 실패하면 기억해 두지 않고 다음번에 다시 시도합니다. */
let LOGIN_TABLE_READY = null;

function ensureLoginTable(env) {
  if (!dbReady(env)) return Promise.resolve(false);
  if (!LOGIN_TABLE_READY) {
    try {
      LOGIN_TABLE_READY = env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS ${LOGIN_TABLE} (
           ip_hash      TEXT PRIMARY KEY,
           window_start INTEGER NOT NULL,
           count        INTEGER NOT NULL,
           updated_at   INTEGER NOT NULL
         )`
      )
        .run()
        .then(() => true)
        .catch((err) => {
          console.error("admin login attempts table", err && err.message ? err.message : err);
          LOGIN_TABLE_READY = null;
          return false;
        });
    } catch (err) {
      console.error("admin login attempts table (sync)", err && err.message ? err.message : err);
      return Promise.resolve(false);
    }
  }
  return LOGIN_TABLE_READY;
}

/** IP 원문은 저장하지 않고, 솔트를 붙인 SHA-256 해시로만 셉니다. */
async function loginKeyOf(request) {
  const cf = request.headers.get("cf-connecting-ip") || "";
  const xff = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const ip = cf || xff || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(ip + "|" + LOGIN_SALT));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** D1 이 없거나 느릴 때를 위한 인메모리 보조 기록(인스턴스 안에서만 유효). */
const HITS = new Map();

function memBlocked(key, now) {
  const rec = HITS.get(key);
  if (!rec) return null;
  if (now - rec.at > LOGIN_WINDOW_MS) {
    HITS.delete(key);
    return null;
  }
  return rec.n >= LOGIN_MAX ? Math.max(1, Math.ceil((rec.at + LOGIN_WINDOW_MS - now) / 1000)) : null;
}

async function loginBlocked(env, key) {
  const now = Date.now();
  const memRetry = memBlocked(key, now);
  if (memRetry) return { blocked: true, retryAfter: memRetry };

  if (await ensureLoginTable(env)) {
    try {
      const row = await env.DB.prepare(
        `SELECT window_start, count FROM ${LOGIN_TABLE} WHERE ip_hash = ?`
      ).bind(key).first();
      if (row) {
        const start = Number(row.window_start) || 0;
        const count = Number(row.count) || 0;
        if (now - start <= LOGIN_WINDOW_MS && count >= LOGIN_MAX) {
          return { blocked: true, retryAfter: Math.max(1, Math.ceil((start + LOGIN_WINDOW_MS - now) / 1000)) };
        }
      }
    } catch (err) {
      /* D1 오류 → 인메모리 기록으로만 판단하고 로그인은 막지 않습니다 */
      console.error("admin login attempts read", err && err.message ? err.message : err);
    }
  }
  return { blocked: false };
}

async function noteFailure(env, key) {
  const now = Date.now();
  const rec = HITS.get(key);
  if (!rec || now - rec.at > LOGIN_WINDOW_MS) HITS.set(key, { at: now, n: 1 });
  else rec.n++;
  if (HITS.size > 500) HITS.clear();

  /* 이미 한도를 넘긴 IP는 더 세지 않습니다(D1 쓰기 절약). 한도 도달 전까지만 기록합니다. */
  if (rec && rec.n > LOGIN_MAX && now - rec.at <= LOGIN_WINDOW_MS) return;
  if (!(await ensureLoginTable(env))) return;
  try {
    await env.DB.prepare(
      `INSERT INTO ${LOGIN_TABLE} (ip_hash, window_start, count, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         count = CASE WHEN excluded.window_start - ${LOGIN_TABLE}.window_start >= ?
                      THEN 1 ELSE ${LOGIN_TABLE}.count + 1 END,
         window_start = CASE WHEN excluded.window_start - ${LOGIN_TABLE}.window_start >= ?
                             THEN excluded.window_start ELSE ${LOGIN_TABLE}.window_start END,
         updated_at = excluded.updated_at`
    ).bind(key, now, now, LOGIN_WINDOW_MS, LOGIN_WINDOW_MS).run();

    /* 오래된 기록은 가끔만 청소합니다(매 요청 DELETE 를 피함) */
    if (Math.random() < 0.05) {
      await env.DB.prepare(`DELETE FROM ${LOGIN_TABLE} WHERE updated_at < ?`)
        .bind(now - 24 * 3600 * 1000)
        .run()
        .catch(() => {});
    }
  } catch (err) {
    /* 기록 실패는 로그인 흐름을 막지 않습니다 */
    console.error("admin login attempts write", err && err.message ? err.message : err);
  }
}

async function clearFailures(env, key) {
  HITS.delete(key);
  if (!(await ensureLoginTable(env))) return;
  try {
    await env.DB.prepare(`DELETE FROM ${LOGIN_TABLE} WHERE ip_hash = ?`).bind(key).run();
  } catch (err) {
    console.error("admin login attempts clear", err && err.message ? err.message : err);
  }
}

async function handle(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const ray = request.headers.get("cf-ray") || "";
  const missing = missingEnv(env);
  const configured = missing.length === 0;
  const rawMethod = request.method.toUpperCase();
  /* HEAD는 GET과 같은 상태 응답을 돌려줍니다(모니터링·링크 검사기가 HEAD를 쓰기도 합니다). */
  const method = rawMethod === "HEAD" ? "GET" : rawMethod;

  if (method !== "GET" && method !== "POST") {
    return fail("method_not_allowed", "GET 또는 POST만 사용할 수 있습니다.", 405, { allow: "GET, HEAD, POST" });
  }

  if (method === "POST") {
    const gate = checkPostSource(request, url);
    if (!gate.ok) {
      auditLog("post_source_rejected", { code: gate.code, ray });
      return fail(gate.code, gate.message, 403);
    }
    if (!isJsonContentType(request)) {
      auditLog("post_content_type_rejected", { code: "bad_content_type", ray });
      return fail("bad_content_type", "Content-Type: application/json 인 요청만 받습니다.", 415);
    }
  }

  const action = (url.searchParams.get("action") || "").toLowerCase();

  /* ── POST ── */
  if (method === "POST") {
    const body = await bodyJson(request);
    const act = String(body.action || action || "").toLowerCase();
    const secure = url.protocol === "https:";

    if (act === "login") {
      if (!configured) {
        auditLog("login_unavailable", { code: "env_missing", missing: missing.join(","), ray });
        return json({
          ok: false,
          code: "env_missing",
          message: ENV_HELP,
          missing,
          configured: false
        });
      }
      const ipKey = await loginKeyOf(request);
      const gate = await loginBlocked(env, ipKey);
      if (gate.blocked) {
        auditLog("login_rate_limited", { code: "too_many", retryAfter: gate.retryAfter, ray });
        return json(
          {
            ok: false,
            code: "too_many",
            message: "로그인 시도가 너무 많습니다. 10분 뒤에 다시 시도해 주세요.",
            retryAfter: gate.retryAfter
          },
          429,
          { "retry-after": String(gate.retryAfter) }
        );
      }
      const okPass = await passwordOk(env, body.password);
      if (!okPass) {
        await noteFailure(env, ipKey);
        auditLog("login_failed", { code: "bad_password", ray });
        await new Promise((r) => setTimeout(r, 350));
        return fail("bad_password", "비밀번호가 맞지 않습니다.", 401);
      }
      await clearFailures(env, ipKey);
      const remember = body.remember === true;
      const hours = remember ? HOURS_REMEMBER : HOURS_SESSION;
      const state = await syncSessionState(env);
      const token = await makeSession(env, hours, state.tv);
      const parts = cookieParts(token);
      const csrfToken = await csrfTokenFor(env, parts ? parts.payload : "");
      return json(
        { ok: true, authed: true, expiresIn: hours * 3600, remember, csrfToken },
        200,
        { "set-cookie": sessionCookie(token, hours * 3600, secure) }
      );
    }

    if (act === "logout") {
      /* 쿠키를 지우는 것만이 아니라, 로그인된 세션이 있으면 D1 세션 버전을 올려
         지금까지 발급한 관리자 쿠키를 모두 서버 쪽에서 폐기합니다(전체 로그아웃). */
      let revoked = false;
      if (configured) {
        const auth = await readSession(env, request);
        if (auth) {
          await bumpSessionVersion(env);
          revoked = true;
        }
      }
      return json({ ok: true, authed: false, revoked }, 200, {
        "set-cookie": sessionCookie("", 0, secure)
      });
    }

    /* 아래는 모두 로그인 필요 */
    if (!configured) {
      return json({ ok: false, code: "env_missing", message: ENV_HELP, missing, configured: false });
    }
    const auth = await readSession(env, request);
    if (!auth) {
      auditLog("auth_failed", { code: "unauthorized", action: act, ray });
      return fail("unauthorized", "로그인이 필요합니다.", 401);
    }

    /* 세션에 묶인 CSRF 토큰 — GET 상태/로그인 응답의 csrfToken 과 X-CSRF-Token 헤더가 같아야 합니다. */
    const csrfExpected = await csrfTokenFor(env, auth.payload);
    const csrfGiven = request.headers.get("x-csrf-token") || "";
    if (!csrfGiven || !safeEqual(csrfGiven, csrfExpected)) {
      auditLog("csrf_failed", { code: "bad_csrf", action: act, ray });
      return fail("bad_csrf", "보안 토큰(X-CSRF-Token)이 없거나 맞지 않습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.", 403);
    }

    if (act === "config") {
      const current = await readJsonFile(env, "site-config.json", CONFIG_DEFAULT);
      const next = cleanConfig(body.config);
      if (body.reset === true) {
        next.banner = Object.assign({}, CONFIG_DEFAULT.banner);
      }
      const out = await writeRepoFile(
        env,
        "site-config.json",
        JSON.stringify(next, null, 2) + "\n",
        "관리자: 사이트 공지·문구 수정",
        current.sha
      );
      return json({ ok: true, config: next, commit: out.commit, commitUrl: out.url });
    }

    if (act === "competitions") {
      const current = await readJsonFile(env, "competitions-extra.json", EXTRA_DEFAULT);
      const next = cleanCompetitionExtra(body.extra);
      const out = await writeRepoFile(
        env,
        "competitions-extra.json",
        JSON.stringify(next, null, 2) + "\n",
        "관리자: 커피대회 일정 수정",
        current.sha
      );
      return json({ ok: true, extra: next, commit: out.commit, commitUrl: out.url });
    }

    if (act === "place") {
      const id = s(body.id, 120);
      if (!id) return fail("bad_id", "산지·농장 id가 없습니다.", 400);
      const fields = cleanPlaceOverride(body.fields);
      const current = await readJsonFile(env, "admin-overrides.json", { places: {}, updatedAt: null });
      const data = current.data && typeof current.data === "object" ? current.data : {};
      const places = data.places && typeof data.places === "object" ? data.places : {};
      places[id] = Object.assign({}, places[id] || {}, fields, { updatedAt: new Date().toISOString() });
      const next = { places, updatedAt: new Date().toISOString() };
      const out = await writeRepoFile(
        env,
        "admin-overrides.json",
        JSON.stringify(next, null, 2) + "\n",
        "관리자: 농장·산지 정보 수정 — " + id,
        current.sha
      );
      return json({ ok: true, places: next.places, commit: out.commit, commitUrl: out.url });
    }

    /* ── 커피행사달력: 검수 상태 바꾸기(승인·반려·대기) ── */
    if (act === "coffee_event_status") {
      if (!dbReady(env)) {
        return fail(
          "db_not_bound",
          "D1(coffee_events) 바인딩이 없습니다. Cloudflare Pages → Settings → Functions → D1 database bindings 에서 변수 이름 DB 로 연결해 주세요.",
          503
        );
      }
      const id = s(body.id, 60);
      const status = String(body.status || "").toLowerCase();
      if (!id) return fail("bad_id", "일정 id가 없습니다.", 400);
      if (EVENT_STATUSES.indexOf(status) < 0) {
        return fail("bad_status", "status 는 approved · rejected · pending 중 하나여야 합니다.", 400);
      }
      try {
        const res = await env.DB.prepare(`UPDATE coffee_events SET status = ? WHERE id = ?`)
          .bind(status, id)
          .run();
        const changed = res && res.meta ? Number(res.meta.changes || 0) : 0;
        if (!changed) return fail("not_found", "그 일정을 찾지 못했습니다.", 404);
        const counts = await eventCounts(env);
        return json({ ok: true, id, status, counts });
      } catch (err) {
        console.error("admin coffee_event_status", err && err.stack ? err.stack : err);
        return fail("db_error", "상태를 바꾸지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
      }
    }

    /* ── 커피행사달력: 관리자 직접 등록(즉시 공개) ── */
    if (act === "coffee_event_create") {
      if (!dbReady(env)) {
        return fail(
          "db_not_bound",
          "D1(coffee_events) 바인딩이 없습니다. Cloudflare Pages → Settings → Functions → D1 database bindings 에서 변수 이름 DB 로 연결해 주세요.",
          503
        );
      }
      const checked = validateEventInput(body.event || body, { trusted: true });
      if (!checked.ok) {
        return fail("invalid", checked.errors[0].message, 400, { errors: checked.errors });
      }
      try {
        const saved = await insertEvent(env, checked.value, "approved");
        const counts = await eventCounts(env);
        return json({ ok: true, event: saved, counts, posterDropped: checked.posterDropped === true });
      } catch (err) {
        console.error("admin coffee_event_create", err && err.stack ? err.stack : err);
        return fail("db_error", "일정을 등록하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
      }
    }

    /* ── 커피행사달력: 관리자 일정 수정(기존 행의 바뀐 필드만 넘기면 나머지는 그대로) ── */
    if (act === "coffee_event_update") {
      if (!dbReady(env)) {
        return fail(
          "db_not_bound",
          "D1(coffee_events) 바인딩이 없습니다. Cloudflare Pages → Settings → Functions → D1 database bindings 에서 변수 이름 DB 로 연결해 주세요.",
          503
        );
      }
      const id = s(body.id, 60);
      if (!id) return fail("bad_id", "일정 id가 없습니다.", 400);
      const patch = body.event && typeof body.event === "object" ? body.event : {};
      try {
        const cur = await env.DB.prepare(`SELECT * FROM coffee_events WHERE id = ?`).bind(id).first();
        if (!cur) return fail("not_found", "그 일정을 찾지 못했습니다.", 404);
        const merged = Object.assign({}, rowToEvent(cur), patch);
        const checked = validateEventInput(merged, { trusted: true });
        if (!checked.ok) return fail("invalid", checked.errors[0].message, 400, { errors: checked.errors });
        const v = checked.value;
        const res = await env.DB.prepare(
          `UPDATE coffee_events
              SET category = ?, title = ?, host_name = ?, roaster_id = ?, district = ?, venue = ?,
                  start_date = ?, end_date = ?, time = ?, fee = ?, tags_json = ?, apply_url = ?, poster_image_url = ?
            WHERE id = ?`
        )
          .bind(
            v.category, v.title, v.hostName, v.roasterId == null ? null : v.roasterId, v.district, v.venue,
            v.startDate, v.endDate, v.time, v.fee, JSON.stringify(v.tags || []), v.applyUrl || "",
            v.posterImageUrl || "", id
          )
          .run();
        const changed = res && res.meta ? Number(res.meta.changes || 0) : 0;
        if (!changed) return fail("not_found", "그 일정을 찾지 못했습니다.", 404);
        const saved = Object.assign({}, v, { id, status: cur.status, createdAt: cur.created_at });
        const counts = await eventCounts(env);
        return json({ ok: true, event: saved, counts, posterDropped: checked.posterDropped === true });
      } catch (err) {
        console.error("admin coffee_event_update", err && err.stack ? err.stack : err);
        return fail("db_error", "일정을 수정하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
      }
    }

    if (act === "place-clear") {
      const id = s(body.id, 120);
      if (!id) return fail("bad_id", "산지·농장 id가 없습니다.", 400);
      const current = await readJsonFile(env, "admin-overrides.json", { places: {}, updatedAt: null });
      const data = current.data && typeof current.data === "object" ? current.data : {};
      const places = data.places && typeof data.places === "object" ? data.places : {};
      delete places[id];
      const next = { places, updatedAt: new Date().toISOString() };
      const out = await writeRepoFile(
        env,
        "admin-overrides.json",
        JSON.stringify(next, null, 2) + "\n",
        "관리자: 농장·산지 수정 되돌리기 — " + id,
        current.sha
      );
      return json({ ok: true, places: next.places, commit: out.commit, commitUrl: out.url });
    }

    return fail("unknown_action", "알 수 없는 action입니다: " + act, 400);
  }

  /* ── GET ── */
  const auth = configured ? await readSession(env, request) : null;
  const session = auth ? auth.session : null;
  const base = {
    ok: true,
    configured,
    missing,
    authed: !!session,
    repo: repoOf(env),
    branch: branchOf(env),
    version: 1
  };
  if (!configured) base.message = ENV_HELP;
  /* 로그인한 사람에게만 현재 서명 키 출처(값 자체는 노출하지 않음)와 CSRF 토큰을 알려 줍니다. */
  if (session) {
    base.sessionKey = sessionSecretSource(env);
    base.csrfToken = await csrfTokenFor(env, auth.payload);
  }

  if (!action || action === "status") {
    return json(base);
  }

  if (!configured) {
    return json(Object.assign({}, base, { ok: false, code: "env_missing", message: ENV_HELP }));
  }
  if (!session) return fail("unauthorized", "로그인이 필요합니다.", 401);

  try {
    if (action === "config") {
      const cur = await readJsonFile(env, "site-config.json", CONFIG_DEFAULT);
      return json(Object.assign({}, base, { config: cleanConfig(cur.data), missingFile: cur.missing }));
    }

    if (action === "competitions") {
      const html = await readRepoFile(env, "competitions.html");
      const extra = await readJsonFile(env, "competitions-extra.json", EXTRA_DEFAULT);
      if (html.missing) throw new ApiError("missing", "competitions.html을 찾지 못했습니다.", 502);
      const items = parseCompetitions(html.text || "");
      return json(
        Object.assign({}, base, {
          items: applyExtra(items, extra.data),
          rawCount: items.length,
          extra: extra.data,
          extraMissing: extra.missing
        })
      );
    }

    if (action === "coffee_events") {
      if (!dbReady(env)) {
        return json(Object.assign({}, base, {
          dbBound: false,
          events: [],
          counts: { pending: 0, approved: 0, rejected: 0, total: 0 },
          message: "D1(coffee_events) 바인딩이 없습니다. Cloudflare Pages → Settings → Functions → D1 database bindings 에서 변수 이름 DB 로 연결한 뒤 migrations/0001_coffee_events.sql · 0002_seed_coffee_events.sql 을 적용해 주세요."
        }));
      }
      try {
        const events = await listAllEvents(env);
        return json(Object.assign({}, base, {
          dbBound: true,
          events,
          counts: await eventCounts(env)
        }));
      } catch (err) {
        console.error("admin coffee_events", err && err.stack ? err.stack : err);
        return json(Object.assign({}, base, {
          dbBound: true,
          events: [],
          counts: { pending: 0, approved: 0, rejected: 0, total: 0 },
          message: "coffee_events 테이블을 읽지 못했습니다. migrations/0001_coffee_events.sql 을 적용했는지 확인해 주세요."
        }));
      }
    }

    if (action === "places") {
      const data = await loadBeans(env);
      return json(Object.assign({}, base, { results: placeSearch(data, url.searchParams.get("q")) }));
    }

    if (action === "place") {
      const data = await loadBeans(env);
      const detail = placeDetail(data, url.searchParams.get("id") || "");
      if (!detail) return fail("not_found", "그 산지·농장을 카탈로그에서 찾지 못했습니다.", 404);
      const ov = await readJsonFile(env, "admin-overrides.json", { places: {}, updatedAt: null });
      const places = (ov.data && ov.data.places) || {};
      return json(Object.assign({}, base, { place: detail, override: places[detail.id] || null, overrides: places }));
    }

    return fail("unknown_action", "알 수 없는 action입니다: " + action, 400);
  } catch (err) {
    if (err instanceof ApiError) return fail(err.code, err.message, err.status);
    console.error("admin api error", err && err.stack ? err.stack : err);
    return fail("server_error", "서버에서 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
  }
}

export async function onRequest(context) {
  try {
    return await handle(context);
  } catch (err) {
    if (err instanceof ApiError) return fail(err.code, err.message, err.status);
    console.error("admin api crashed", err && err.stack ? err.stack : err);
    return fail("server_error", "서버에서 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
  }
}
