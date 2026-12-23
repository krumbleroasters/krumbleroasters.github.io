/**
 * 온커피로그 NAS 수집 결과 수신 API — Cloudflare Pages Functions + D1
 *
 *   POST /api/nas-sync   ← 유그린 NAS 워커가 수집 결과를 밀어 넣습니다(단방향 Push)
 *   GET  /api/nas-sync   → 최근 스냅샷·상태 (Bearer NAS_SYNC_TOKEN 또는 관리자 세션)
 *
 * · 단방향: NAS 는 보내기만 하고, 사이트는 NAS 쪽으로 아무것도 요청하지 않습니다.
 *   포트 포워딩·DDNS 없이 NAS → https://oncoffeelog.pages.dev 한 방향만 열면 됩니다.
 * · env.NAS_SYNC_TOKEN(16자 이상)이 없으면 POST·GET 모두 503 입니다(무방비 오픈 금지).
 *   ADMIN_PASSWORD · SESSION_SECRET 과는 완전히 분리된 전용 토큰만 봅니다.
 *   토큰 비교는 두 값을 SHA-256 으로 접어 바이트 단위 상수 시간(XOR 누적)으로 합니다.
 *   (GET 만 예외로 관리자 세션 쿠키를 허용합니다 — 대시보드에서 눈으로 확인하려고.)
 * · 본문 상한 256KB, 1분 15회 제한, D1 에 최근 50건만 남깁니다.
 * · 수집 결과에는 국내 수입사·매입가·수집 출처가 들어 있으므로 GET 은 인증된 요청에만
 *   응답하고, 모든 응답에 no-store · noindex 를 붙입니다. 공개 화면·공개 API 로는 내보내지 않습니다.
 * · 오류 응답에는 본문값을 되돌려 주지 않고 필드 이름만 알려 줍니다.
 * · 이 파일에는 비밀값이 없습니다. 저장소에 커밋해도 안전합니다.
 */

const TABLE = "nas_sync_snapshots";
const RATE_TABLE = "nas_sync_rate_limits";

const MIN_TOKEN_LEN = 16;
const MAX_BODY_BYTES = 256 * 1024;
const KEEP_ROWS = 50;

const RATE_WINDOW_MS = 60 * 1000; // 1분
const RATE_MAX = 15; // 창당 최대 15회
const RATE_SALT = "oncoffeelog-nas-sync-v1";

const MAX_NOTICE_ITEMS = 40;
const MAX_BEAN_ITEMS = 60;
const MAX_COUNT = 1000000;

/* 관리자 세션 쿠키(admin.js 와 같은 이름·규칙) */
const COOKIE_NAME = "ci_admin";
const ADMIN_SESSION_VERSION = 2;
const ADMIN_META_TABLE = "admin_meta";
const TV_KEY = "session_version";
const PW_FP_KEY = "password_fingerprint";

/* ────────────────────────── 응답 도우미 ────────────────────────── */

const BASE_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer"
};

function json(body, status = 200, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({}, BASE_HEADERS, extraHeaders || {})
  });
}

function fail(code, message, status = 400, extra) {
  return json(Object.assign({ ok: false, code, message }, extra || {}), status);
}

/* 구조화 보안 로그(2026-12-24, 보안 Top 5) — Bearer 토큰·쿠키·IP 원문은 절대 남기지 않습니다. */
function auditLog(event, fields) {
  try {
    console.warn(JSON.stringify(Object.assign({ ts: new Date().toISOString(), level: "warn", api: "nas-sync", event }, fields || {})));
  } catch (e) {
    /* 로그 직렬화 실패가 응답을 깨지 않게 */
  }
}

/* ────────────────────────── 공용 도우미 ────────────────────────── */

function dbReady(env) {
  return !!(env && env.DB && typeof env.DB.prepare === "function");
}

function str(value, max) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function cleanUrl(value) {
  const v = str(value, 500);
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.href.slice(0, 500);
  } catch (e) {
    return "";
  }
}

/* ────────────────────────── 토큰 ────────────────────────── */

function tokenOf(env) {
  return String((env && env.NAS_SYNC_TOKEN) || "").trim();
}

function tokenConfigured(env) {
  return tokenOf(env).length >= MIN_TOKEN_LEN;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

async function sha256Bytes(text) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(String(text)));
  return new Uint8Array(digest);
}

/** Bearer 토큰을 꺼냅니다. 없거나 형식이 다르면 빈 문자열. */
function bearerOf(request) {
  const raw = String((request.headers.get("authorization") || "")).trim();
  const m = /^Bearer\s+([^\s]+)$/i.exec(raw);
  return m ? m[1] : "";
}

/**
 * 전용 토큰 비교. 두 값을 SHA-256 으로 접어 길이도 숨기고,
 * 바이트 단위 XOR 누적으로 앞자리에서 빨리 빠져나가지 않게 합니다.
 */
export async function tokenMatches(env, presented) {
  const expected = tokenOf(env);
  const given = String(presented == null ? "" : presented).trim();
  if (expected.length < MIN_TOKEN_LEN || !given) return false;
  const [a, b] = await Promise.all([sha256Bytes(expected), sha256Bytes(given)]);
  let diff = a.length ^ b.length;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/* ────────────────────────── 관리자 세션(admin.js 와 같은 규칙) ──────────────────────────
 * nas-sync.js 만 배포 파일로 추가하기 위해 세션 검증을 이 파일 안에 함께 둡니다.
 * admin.js 의 세션 규칙(쿠키 이름 · SESSION_SECRET 우선 · 비밀번호 파생 폴백)을 바꿀 때는
 * 이 블록도 같이 고쳐야 합니다.
 */

function b64url(bytes) {
  const b = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(value) {
  const s = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const pad = s.length % 4 ? "=".repeat(4 - (s.length % 4)) : "";
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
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

function sessionSecret(env) {
  const direct = env && env.SESSION_SECRET ? String(env.SESSION_SECRET) : "";
  if (direct.length >= 16) return "s1:" + direct;
  const base = (env && (env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD)) || "";
  return "d1:oncoffeelog-admin-session:" + String(base);
}

function sessionSecretSource(env) {
  const direct = env && env.SESSION_SECRET ? String(env.SESSION_SECRET) : "";
  return direct.length >= 16 ? "env" : "password";
}

const KID_CACHE = new Map();

/* 서명 키 식별자(kid) — admin.js 의 sessionKeyId 와 같은 규칙 */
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

function getCookie(request, name) {
  const raw = request.headers.get("cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

/* ── 관리자 세션 버전·비밀번호 지문(D1 admin_meta) — admin.js 와 같은 규칙 ──
 * 세션 폐기(로그아웃·비밀번호 변경)가 이 API 의 관리자 세션 인증에도 적용되도록
 * admin.js 의 syncSessionState 와 같은 계산을 합니다(테이블·키 이름까지 동일). */

let MEM_TV = 1;
let MEM_REVOKED_BELOW = 0;
let META_TABLE_READY = null;

function ensureMetaTable(env) {
  if (!dbReady(env)) return Promise.resolve(false);
  if (!META_TABLE_READY) {
    try {
      META_TABLE_READY = env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS ${ADMIN_META_TABLE} (
           key        TEXT PRIMARY KEY,
           value      TEXT NOT NULL,
           updated_at INTEGER NOT NULL
         )`
      )
        .run()
        .then(() => true)
        .catch(() => {
          META_TABLE_READY = null;
          return false;
        });
    } catch (e) {
      return Promise.resolve(false);
    }
  }
  return META_TABLE_READY;
}

async function metaRead(env) {
  if (!(await ensureMetaTable(env))) return null;
  try {
    const res = await env.DB.prepare(`SELECT key, value FROM ${ADMIN_META_TABLE} WHERE key IN (?, ?)`)
      .bind(TV_KEY, PW_FP_KEY)
      .all();
    const out = {};
    for (const row of (res && res.results) || []) out[String(row.key)] = String(row.value);
    return out;
  } catch (e) {
    return null;
  }
}

async function metaWrite(env, key, value) {
  if (!(await ensureMetaTable(env))) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ${ADMIN_META_TABLE} (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
      .bind(key, String(value), Date.now())
      .run();
    return true;
  } catch (e) {
    return false;
  }
}

async function passwordFingerprint(env) {
  const base = String((env && (env.ADMIN_PASSWORD_HASH || env.ADMIN_PASSWORD)) || "");
  return hmac(sessionSecret(env), "oncoffeelog-pwfp-v1:" + base);
}

/** 현재 세션 버전과 비밀번호 지문을 맞춥니다(비밀번호가 바뀌었으면 버전 +1). */
async function syncAdminSessionState(env) {
  const fp = await passwordFingerprint(env);
  const meta = await metaRead(env);
  if (!meta) return { tv: MEM_TV, source: "memory", revokedBelow: MEM_REVOKED_BELOW };

  let tv = parseInt(meta[TV_KEY], 10);
  const hasTv = Number.isInteger(tv) && tv >= 1;
  if (!hasTv) tv = 1;
  const storedFp = meta[PW_FP_KEY] || "";

  if (!storedFp) {
    if (!hasTv) await metaWrite(env, TV_KEY, "1");
    await metaWrite(env, PW_FP_KEY, fp);
  } else if (storedFp !== fp) {
    const next = tv + 1;
    if (await metaWrite(env, TV_KEY, String(next))) {
      tv = next;
      await metaWrite(env, PW_FP_KEY, fp);
    }
  } else if (!hasTv) {
    await metaWrite(env, TV_KEY, String(tv));
  }

  MEM_TV = tv;
  MEM_REVOKED_BELOW = 0;
  return { tv, source: "d1" };
}

/** 유효한 관리자 세션이면 세션 데이터, 아니면 null. (admin.js 의 readSession 과 같은 규칙) */
async function readAdminSession(env, request) {
  if (!(env && (env.ADMIN_PASSWORD || env.ADMIN_PASSWORD_HASH))) return null;
  const raw = getCookie(request, COOKIE_NAME);
  if (!raw) return null;
  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!safeEqual(sig, await hmac(sessionSecret(env), payload))) return null;
  let data;
  try {
    data = JSON.parse(dec.decode(unb64url(payload)));
  } catch (e) {
    return null;
  }
  if (!data || data.u !== "admin" || data.v !== ADMIN_SESSION_VERSION) return null;
  if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
  if (!Number.isInteger(data.tv) || data.tv < 1) return null;
  if (data.kid !== (await sessionKeyId(env))) return null;
  const state = await syncAdminSessionState(env);
  if (state.source === "d1") {
    if (state.tv !== data.tv) return null;
  } else if (state.revokedBelow && data.tv < state.revokedBelow) {
    return null;
  }
  return data;
}

/* ────────────────────────── 입력 검증 ────────────────────────── */

/* "2026-12-17T09:19:29Z" · "2026-12-17T09:19:29+00:00" · "2026-12-17 18:19:29 KST" 모두 허용 */
const OBSERVED_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d{1,3})?(\s*(Z|[+-]\d{2}:?\d{2})|\s*KST)?$/i;

function countOf(value) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT) return value;
  if (typeof value === "string" && /^\d{1,7}$/.test(value.trim())) {
    const n = parseInt(value.trim(), 10);
    return n <= MAX_COUNT ? n : null;
  }
  return null;
}

function cleanItems(value, max) {
  if (value == null) return [];
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const raw of value.slice(0, max)) {
    if (!raw || typeof raw !== "object") continue;
    const title = str(raw.title, 200);
    if (!title) continue;
    const item = { source: str(raw.source, 60), title, url: cleanUrl(raw.url) };
    const detectedAt = str(raw.detectedAt, 40);
    if (detectedAt) item.detectedAt = detectedAt;
    out.push(item);
  }
  return out;
}

/**
 * NAS 가 보낸 본문을 검사하고, 저장할 형태로 정리합니다.
 * 통과한 값만 저장하므로 본문에 다른 필드를 끼워 넣어도 D1 에는 들어가지 않습니다.
 */
export function validatePayload(input) {
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : null;
  if (!src) return { ok: false, errors: [{ field: "body", message: "본문은 JSON 객체여야 합니다." }] };

  const errors = [];

  const observedAt = str(src.observedAt, 40);
  if (!observedAt) errors.push({ field: "observedAt", message: "observedAt 이 필요합니다." });
  else if (!OBSERVED_RE.test(observedAt)) {
    errors.push({ field: "observedAt", message: "observedAt 은 YYYY-MM-DDTHH:MM:SS(Z·오프셋) 형식이어야 합니다." });
  }

  const noticeTotal = countOf(src.noticeTotal);
  const beanTotal = countOf(src.beanTotal);
  const newNotices = countOf(src.newNotices);
  const newBeans = countOf(src.newBeans);
  if (noticeTotal === null) errors.push({ field: "noticeTotal", message: "noticeTotal 은 0 이상 정수여야 합니다." });
  if (beanTotal === null) errors.push({ field: "beanTotal", message: "beanTotal 은 0 이상 정수여야 합니다." });
  if (newNotices === null) errors.push({ field: "newNotices", message: "newNotices 는 0 이상 정수여야 합니다." });
  if (newBeans === null) errors.push({ field: "newBeans", message: "newBeans 는 0 이상 정수여야 합니다." });

  const noticeItems = cleanItems(src.newNoticeItems, MAX_NOTICE_ITEMS);
  const beanItems = cleanItems(src.newBeanItems, MAX_BEAN_ITEMS);
  if (noticeItems === null) errors.push({ field: "newNoticeItems", message: "newNoticeItems 는 배열이어야 합니다." });
  if (beanItems === null) errors.push({ field: "newBeanItems", message: "newBeanItems 는 배열이어야 합니다." });

  let errList = [];
  if (src.errors != null) {
    if (!Array.isArray(src.errors)) errors.push({ field: "errors", message: "errors 는 배열이어야 합니다." });
    else errList = src.errors.slice(0, 20).map((e) => str(e, 300)).filter(Boolean);
  }

  if (errors.length) return { ok: false, errors };

  const value = {
    observedAt,
    noticeTotal,
    beanTotal,
    newNotices,
    newBeans,
    newNoticeItems: noticeItems,
    newBeanItems: beanItems,
    errors: errList,
    mailSent: src.mailSent === true,
    lastRun: str(src.lastRun, 40),
    pushedBy: str(src.pushedBy, 40)
  };
  return { ok: true, value };
}

/* ────────────────────────── D1 준비 ────────────────────────── */

/* 같은 env.DB 면 CREATE TABLE 을 한 번만 실행합니다(실패하면 기억하지 않고 다음에 재시도). */
const TABLES_READY = new WeakMap();

function ensureTables(env) {
  if (!dbReady(env)) return Promise.resolve(false);
  const db = env.DB;
  if (!TABLES_READY.has(db)) {
    const p = (async () => {
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS ${TABLE} (
             id           INTEGER PRIMARY KEY AUTOINCREMENT,
             observed_at  TEXT NOT NULL,
             payload_json TEXT NOT NULL,
             created_at   TEXT NOT NULL
           )`
        )
        .run();
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS ${RATE_TABLE} (
             bucket       TEXT PRIMARY KEY,
             window_start INTEGER NOT NULL,
             count        INTEGER NOT NULL
           )`
        )
        .run();
      return true;
    })().catch((err) => {
      console.error("nas-sync tables", err && err.message ? err.message : err);
      TABLES_READY.delete(db);
      return false;
    });
    TABLES_READY.set(db, p);
  }
  return TABLES_READY.get(db);
}

/** 최근 KEEP_ROWS 건만 남기고 오래된 스냅샷을 지웁니다. 실패해도 저장은 성공으로 둡니다. */
async function pruneSnapshots(env) {
  try {
    await env.DB.prepare(
      `DELETE FROM ${TABLE} WHERE id NOT IN (SELECT id FROM ${TABLE} ORDER BY id DESC LIMIT ${KEEP_ROWS})`
    ).run();
    return true;
  } catch (err) {
    console.error("nas-sync prune", err && err.message ? err.message : err);
    return false;
  }
}

/* ────────────────────────── 빈도 제한 ────────────────────────── */

const MEM_RATE = new Map();

function clientIp(request) {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

async function rateKeyOf(request) {
  const digest = await sha256Bytes(clientIp(request) + "|" + RATE_SALT);
  return Array.from(digest)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/**
 * 1분 창에서 RATE_MAX 회까지. D1 이 있으면 D1 에 남겨 재시작에도 유지하고,
 * D1 이 없거나 오류면 인메모리 기록으로 계속합니다(인스턴스 안에서만 유효).
 */
async function rateCheck(env, key) {
  const now = Date.now();
  if (await ensureTables(env)) {
    try {
      const row = await env.DB.prepare(
        `SELECT window_start, count FROM ${RATE_TABLE} WHERE bucket = ?`
      )
        .bind(key)
        .first();
      const start = row ? Number(row.window_start) || 0 : 0;
      const count = row ? Number(row.count) || 0 : 0;
      if (!row || now - start >= RATE_WINDOW_MS) {
        await env.DB.prepare(
          `INSERT INTO ${RATE_TABLE} (bucket, window_start, count) VALUES (?, ?, 1)
           ON CONFLICT(bucket) DO UPDATE SET window_start = excluded.window_start, count = 1`
        )
          .bind(key, now)
          .run();
        return { limited: false, remaining: RATE_MAX - 1 };
      }
      if (count >= RATE_MAX) {
        return {
          limited: true,
          retryAfter: Math.max(1, Math.ceil((start + RATE_WINDOW_MS - now) / 1000))
        };
      }
      await env.DB.prepare(`UPDATE ${RATE_TABLE} SET count = count + 1 WHERE bucket = ?`).bind(key).run();
      return { limited: false, remaining: Math.max(0, RATE_MAX - (count + 1)) };
    } catch (err) {
      /* D1 오류 → 인메모리로 계속 */
    }
  }

  const rec = MEM_RATE.get(key);
  if (!rec || now - rec.windowStart >= RATE_WINDOW_MS) {
    MEM_RATE.set(key, { windowStart: now, count: 1 });
    if (MEM_RATE.size > 500) MEM_RATE.clear();
    return { limited: false, remaining: RATE_MAX - 1, memory: true };
  }
  if (rec.count >= RATE_MAX) {
    return {
      limited: true,
      retryAfter: Math.max(1, Math.ceil((rec.windowStart + RATE_WINDOW_MS - now) / 1000))
    };
  }
  rec.count += 1;
  return { limited: false, remaining: Math.max(0, RATE_MAX - rec.count), memory: true };
}

/* ────────────────────────── 본문 ────────────────────────── */

async function readBody(request) {
  const len = parseInt(request.headers.get("content-length") || "0", 10);
  if (len && len > MAX_BODY_BYTES) return { tooLarge: true };
  let text;
  try {
    text = await request.text();
  } catch (e) {
    return { badBody: true };
  }
  if (enc.encode(text).length > MAX_BODY_BYTES) return { tooLarge: true };
  if (!text.trim()) return { badJson: true };
  try {
    return { data: JSON.parse(text) };
  } catch (e) {
    return { badJson: true };
  }
}

/* ────────────────────────── GET ────────────────────────── */

function payloadSummary(payload) {
  if (!payload || typeof payload !== "object") return null;
  return {
    observedAt: str(payload.observedAt, 40),
    noticeTotal: countOf(payload.noticeTotal),
    beanTotal: countOf(payload.beanTotal),
    newNotices: countOf(payload.newNotices),
    newBeans: countOf(payload.newBeans),
    errorCount: Array.isArray(payload.errors) ? payload.errors.length : 0,
    mailSent: payload.mailSent === true
  };
}

async function handleGet(context) {
  const { request, env } = context;

  if (!tokenConfigured(env)) {
    return fail(
      "not_configured",
      "NAS 동기화가 아직 설정되지 않았습니다(NAS_SYNC_TOKEN 미설정). Cloudflare Pages → Settings → Variables and Secrets 에서 16자 이상 토큰을 넣어 주세요.",
      503
    );
  }

  let auth = "";
  if (await tokenMatches(env, bearerOf(request))) auth = "bearer";
  else if (await readAdminSession(env, request)) auth = "session";
  if (!auth) {
    auditLog("auth_failed", { code: "unauthorized", method: "GET", ray: request.headers.get("cf-ray") || "" });
    return fail("unauthorized", "인증이 필요합니다.", 401);
  }

  const url = new URL(request.url);
  const limitRaw = parseInt(url.searchParams.get("limit") || "", 10);
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(limitRaw, KEEP_ROWS) : 5;
  const full = url.searchParams.get("full") === "1" || url.searchParams.get("payload") === "1";

  const base = { ok: true, auth, dbBound: dbReady(env), keep: KEEP_ROWS };

  if (!dbReady(env)) {
    return json(
      Object.assign({}, base, {
        count: 0,
        latest: null,
        snapshots: [],
        message: "D1(DB) 바인딩이 없어 저장된 스냅샷이 없습니다."
      })
    );
  }

  try {
    const res = await env.DB.prepare(
      `SELECT id, observed_at, payload_json, created_at FROM ${TABLE} ORDER BY id DESC LIMIT ?`
    )
      .bind(limit)
      .all();
    const rows = (res && res.results) || [];
    const snapshots = rows.map((row, idx) => {
      let payload = null;
      let payloadError = false;
      try {
        payload = JSON.parse(row.payload_json || "null");
      } catch (e) {
        payloadError = true;
      }
      const entry = {
        id: Number(row.id),
        observedAt: row.observed_at,
        createdAt: row.created_at,
        summary: payloadSummary(payload)
      };
      if (full || idx === 0) entry.payload = payload;
      if (payloadError) entry.payloadError = true;
      return entry;
    });

    const latest = snapshots[0] || null;
    const latestAt = latest && latest.observedAt ? Date.parse(latest.observedAt) : NaN;
    const latestAgeMinutes = Number.isFinite(latestAt)
      ? Math.max(0, Math.round((Date.now() - latestAt) / 60000))
      : null;

    return json(
      Object.assign({}, base, {
        count: snapshots.length,
        latest,
        latestAgeMinutes,
        snapshots,
        rateLimit: { windowSeconds: RATE_WINDOW_MS / 1000, max: RATE_MAX },
        maxBodyBytes: MAX_BODY_BYTES
      })
    );
  } catch (err) {
    console.error("nas-sync GET", err && err.stack ? err.stack : err);
    return json(
      Object.assign({}, base, {
        count: 0,
        latest: null,
        snapshots: [],
        dbError: true,
        message: "저장된 스냅샷을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요."
      })
    );
  }
}

/* ────────────────────────── POST ────────────────────────── */

async function handlePost(context) {
  const { request, env } = context;

  if (!tokenConfigured(env)) {
    return fail(
      "not_configured",
      "NAS 동기화가 아직 설정되지 않았습니다(NAS_SYNC_TOKEN 미설정). Cloudflare Pages → Settings → Variables and Secrets 에서 16자 이상 토큰을 넣어 주세요.",
      503
    );
  }

  if (!(await tokenMatches(env, bearerOf(request)))) {
    auditLog("auth_failed", { code: "unauthorized", method: "POST", ray: request.headers.get("cf-ray") || "" });
    return fail("unauthorized", "인증이 필요합니다.", 401);
  }

  let key = "unknown";
  try {
    key = await rateKeyOf(request);
  } catch (e) {
    key = "fallback";
  }
  const rate = await rateCheck(env, key);
  if (rate.limited) {
    auditLog("rate_limited", { code: "rate_limited", method: "POST", retryAfter: rate.retryAfter || 60, ray: request.headers.get("cf-ray") || "" });
    return json(
      {
        ok: false,
        code: "rate_limited",
        message: "전송이 너무 잦습니다. 잠시 뒤 다시 보내 주세요.",
        retryAfter: rate.retryAfter || 60
      },
      429,
      { "retry-after": String(rate.retryAfter || 60) }
    );
  }

  const body = await readBody(request);
  if (body.tooLarge) {
    return fail("too_large", "본문이 너무 큽니다(상한 256KB).", 413);
  }
  if (body.badJson) return fail("bad_body", "본문이 올바른 JSON 이 아닙니다.", 400);
  if (body.badBody) return fail("bad_body", "본문을 읽지 못했습니다.", 400);

  const checked = validatePayload(body.data);
  if (!checked.ok) {
    return fail("invalid", checked.errors[0].message, 400, { errors: checked.errors });
  }

  if (!dbReady(env)) {
    return fail(
      "db_not_bound",
      "D1(DB) 바인딩이 없어 수집 결과를 저장할 수 없습니다. Cloudflare Pages → Settings → Functions → D1 database bindings 에서 변수 이름 DB 로 연결해 주세요.",
      503
    );
  }

  const nowIso = new Date().toISOString();
  try {
    await ensureTables(env);
    const res = await env.DB.prepare(
      `INSERT INTO ${TABLE} (observed_at, payload_json, created_at) VALUES (?, ?, ?)`
    )
      .bind(checked.value.observedAt, JSON.stringify(checked.value), nowIso)
      .run();
    const lastId = res && res.meta && res.meta.last_row_id != null ? Number(res.meta.last_row_id) : null;
    const pruned = await pruneSnapshots(env);
    return json({
      ok: true,
      id: lastId,
      observedAt: checked.value.observedAt,
      createdAt: nowIso,
      newNotices: checked.value.newNotices,
      newBeans: checked.value.newBeans,
      kept: KEEP_ROWS,
      pruned,
      remaining: rate.remaining
    }, 201);
  } catch (err) {
    console.error("nas-sync POST", err && err.stack ? err.stack : err);
    const msg = String((err && err.message) || "");
    if (/no such table/i.test(msg)) {
      return fail("db_not_ready", "저장 테이블을 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 503);
    }
    return fail("db_error", "수집 결과를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500);
  }
}

/* ────────────────────────── 본체 ────────────────────────── */

export async function onRequest(context) {
  try {
    const method = String((context.request && context.request.method) || "GET").toUpperCase();
    if (method === "HEAD") return await handleGet(context);
    if (method === "GET") return await handleGet(context);
    if (method === "POST") return await handlePost(context);
    return fail("method_not_allowed", "GET 또는 POST 만 사용할 수 있습니다.", 405, {
      allow: "GET, HEAD, POST"
    });
  } catch (err) {
    console.error("nas-sync crashed", err && err.stack ? err.stack : err);
    return fail("server_error", "서버에서 처리하지 못했습니다.", 500);
  }
}
