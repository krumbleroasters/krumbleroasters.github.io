/**
 * 온커피로그 커피행사달력 API — Cloudflare Pages Functions + D1
 *
 *   GET  /api/coffee-events   → 승인(approved) 일정 목록 (camelCase JSON)
 *   POST /api/coffee-events   → 퍼블릭 커핑 일정 제보 (status = 'pending')
 *
 * · D1 바인딩(context.env.DB)이 없거나 테이블이 아직 없어도 500 으로 깨지지 않고
 *   { ok:true, source:"fallback", dbBound:false, events:[] } 를 돌려줍니다.
 *   프론트엔드는 이때 coffee-schedule-seed.json 으로 화면을 채웁니다.
 * · 제보는 IP 해시 기준 10분에 5회로 제한합니다(D1 + 인메모리 폴백).
 * · 본문·포스터는 읽는 단계에서 조기 차단합니다(2026-12-24, 보안 Top 5):
 *   - 본문은 스트림으로 읽으며 상한(MAX_BODY_BYTES)을 넘기 전에 연결을 끊습니다(413).
 *   - 포스터 data URL 이 저장 상한(800KB)을 넘으면 다 받기 전에 거부합니다(413 poster_too_large).
 *   - 예전에는 5MB 까지 받은 뒤 800KB 초과 포스터를 버렸습니다.
 * · 주요 이상(D1 장애 폴백·쓰기 실패·차단 사유)은 비밀값 없이 JSON 한 줄로 로그를 남깁니다.
 * · Cloudflare Turnstile 은 TURNSTILE_SECRET_KEY 환경변수가 있을 때만 검증합니다(기본 꺼짐).
 *   켜는 법: Cloudflare 대시보드에서 Turnstile 위젯을 만들고 Pages 환경변수에 TURNSTILE_SECRET_KEY(비밀),
 *   competitions.html 의 TURNSTILE_SITE_KEY 상수에 Site Key 를 넣으면 위젯과 서버 검증이 함께 켜집니다.
 * · oncoffeelog.com(GitHub Pages)에서 부를 수 있도록 허용 출처
 *   (oncoffeelog.com · www.oncoffeelog.com · oncoffeelog.pages.dev)에만 CORS 헤더를 붙입니다.
 * · 이 파일에는 비밀값이 없습니다. 저장소에 커밋해도 안전합니다.
 */

const TABLE = "coffee_events";
const RATE_TABLE = "coffee_event_rate_limits";

const RATE_WINDOW_MS = 10 * 60 * 1000;   // 10분
const RATE_MAX = 5;                      // 창당 최대 5회
const RATE_SALT = "oncoffeelog-coffee-events-v1";

const MAX_STORE_BYTES = 800 * 1024;         // D1 row 보호를 위한 포스터 저장 상한 (800KB)
const MAX_POSTER_BYTES = MAX_STORE_BYTES;   // 입력 상한 = 저장 상한 — 넘으면 조기 거부(413)
/* 본문 상한: 800KB 포스터의 base64(약 1.07MB) + 나머지 필드·JSON 여유 */
const MAX_BODY_BYTES = Math.ceil((MAX_POSTER_BYTES * 4) / 3) + 128 * 1024;
/* data URL 이 이 글자 수를 넘으면(공백 제외) 스트림 도중 조기 거부 */
const POSTER_DATA_CHARS = Math.ceil((MAX_POSTER_BYTES * 4) / 3) + 64;
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const CATEGORIES = ["cupping", "competition"];
export const STATUSES = ["pending", "approved", "rejected"];
const POSTER_MIMES = ["image/jpeg", "image/png", "image/webp"];

/* GitHub Pages(oncoffeelog.com)에서 이 API(pages.dev)를 부를 때 허용하는 출처 */
const ALLOWED_ORIGINS = [
  "https://oncoffeelog.com",
  "https://www.oncoffeelog.com",
  "https://oncoffeelog.pages.dev"
];

/* ────────────────────────── 응답 도우미 ────────────────────────── */

const BASE_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "referrer-policy": "no-referrer"
};

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({}, BASE_HEADERS, extraHeaders)
  });
}

function fail(code, message, status = 400, extra = {}) {
  return json(
    Object.assign({ ok: false, code, message }, extra),
    status,
    { "cache-control": "no-store" }
  );
}

/* ────────────────────────── 구조화 로그 (관측성) ──────────────────────────
 * Cloudflare Workers Logs에서 event·code로 바로 찾을 수 있게 JSON 한 줄로 남깁니다.
 * 비밀값·토큰·쿠키·IP 원문·이메일은 절대 남기지 않습니다(cf-ray 요청 ID만 참고용). */

function logEvent(level, event, fields) {
  try {
    const payload = Object.assign(
      { ts: new Date().toISOString(), level, api: "coffee-events", event },
      fields || {}
    );
    const line = JSON.stringify(payload);
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  } catch (e) {
    /* 로그 직렬화 실패가 응답을 깨뜨리지 않게 */
  }
}

function errInfo(err) {
  if (!err) return { errorName: "Error", errorMessage: "unknown" };
  return {
    errorName: String(err.name || "Error").slice(0, 40),
    errorMessage: String(err.message || err).slice(0, 200)
  };
}

function rayOf(context) {
  try {
    const req = context && context.request;
    return (req && req.headers && req.headers.get("cf-ray")) || "";
  } catch (e) {
    return "";
  }
}

/* ────────────────────────── CORS (oncoffeelog.com ↔ pages.dev) ────────────────────────── */

function allowedOrigin(request) {
  const origin = request && request.headers
    ? String(request.headers.get("origin") || "")
    : "";
  return ALLOWED_ORIGINS.indexOf(origin) >= 0 ? origin : "";
}

/** 모든 응답(GET·POST·400·405·413·429·500·503)에 CORS 헤더를 붙입니다. */
function withCors(request, response) {
  const headers = new Headers(response.headers);
  const vary = headers.get("vary");
  if (!vary) headers.set("vary", "Origin");
  else if (!/(^|,)\s*origin\s*(,|$)/i.test(vary)) headers.set("vary", vary + ", Origin");
  const origin = allowedOrigin(request);
  if (origin) headers.set("access-control-allow-origin", origin);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

/** OPTIONS preflight — 허용 출처에만 204 + CORS 헤더. */
function preflight(request) {
  const headers = new Headers({
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    "access-control-max-age": "86400",
    "vary": "Origin",
    "cache-control": "no-store"
  });
  const origin = allowedOrigin(request);
  if (origin) headers.set("access-control-allow-origin", origin);
  return new Response(null, { status: 204, headers });
}

/* ────────────────────────── 공용 도우미 ────────────────────────── */

export function dbReady(env) {
  return !!(env && env.DB && typeof env.DB.prepare === "function");
}

function str(value, max) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, max);
}

export function tagsOf(value) {
  let list = [];
  if (Array.isArray(value)) list = value;
  else if (typeof value === "string") list = value.split(/[,，]/);
  const out = [];
  for (const raw of list) {
    const t = str(raw, 24);
    if (t && out.indexOf(t) < 0) out.push(t);
    if (out.length >= 4) break;
  }
  return out;
}

export function isIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) return false;
  const [y, m, d] = String(s).split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** applyUrl 은 http(s) 만 통과시킵니다 (javascript:, data: 같은 XSS 차단). */
export function cleanApplyUrl(value) {
  const v = str(value, 500);
  if (!v) return { ok: true, value: "" };
  if (!/^https?:\/\//i.test(v)) return { ok: false, value: "" };
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, value: "" };
    return { ok: true, value: u.href };
  } catch (e) {
    return { ok: false, value: "" };
  }
}

/** data URL 이면 MIME·크기를 확인합니다. http(s) 주소는 그대로 통과. */
export function cleanPoster(value) {
  const v = String(value == null ? "" : value).trim();
  if (!v) return { ok: true, value: "" };
  if (/^https?:\/\//i.test(v)) return { ok: true, value: v.slice(0, 1000) };
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(v);
  if (!m) return { ok: false, value: "" };
  const mime = m[1].toLowerCase();
  if (POSTER_MIMES.indexOf(mime) < 0) return { ok: false, value: "", reason: "mime" };
  const b64 = m[2].replace(/\s+/g, "");
  const bytes = Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
  if (bytes > MAX_POSTER_BYTES) return { ok: false, value: "", reason: "size", bytes };
  return { ok: true, value: "data:" + mime + ";base64," + b64, bytes, mime };
}

/**
 * 입력 검증·정리.
 * opts.trusted = true 이면 관리자 등록(카테고리·상태·roasterId 를 그대로 받습니다).
 */
export function validateEventInput(input, opts = {}) {
  const src = input && typeof input === "object" ? input : {};
  const trusted = opts.trusted === true;
  const errors = [];

  const title = str(src.title, 120);
  const hostName = str(src.hostName || src.host, 120);
  const venue = str(src.venue, 200);
  const district = str(src.district, 60);
  const startDate = str(src.startDate, 10);
  const endRaw = str(src.endDate, 10);
  const endDate = endRaw || startDate;

  if (!title) errors.push({ field: "title", message: "행사명을 입력해 주세요." });
  if (!hostName) errors.push({ field: "hostName", message: "주최 로스터리·수입사를 입력해 주세요." });
  if (!venue) errors.push({ field: "venue", message: "장소를 입력해 주세요." });
  if (!district) errors.push({ field: "district", message: "지역을 골라 주세요." });
  if (!isIsoDate(startDate)) errors.push({ field: "startDate", message: "시작일을 YYYY-MM-DD 형식으로 입력해 주세요." });
  if (endRaw && !isIsoDate(endRaw)) errors.push({ field: "endDate", message: "종료일을 YYYY-MM-DD 형식으로 입력해 주세요." });
  if (isIsoDate(startDate) && isIsoDate(endDate) && endDate < startDate) {
    errors.push({ field: "endDate", message: "종료일이 시작일보다 빠릅니다." });
  }

  let category = str(src.category, 20).toLowerCase();
  if (trusted) {
    if (CATEGORIES.indexOf(category) < 0) category = "cupping";
  } else {
    // 공개 제보 화면은 퍼블릭 커핑만 받습니다(값이 비었거나 이상하면 cupping).
    category = category === "competition" ? "competition" : "cupping";
  }

  const url = cleanApplyUrl(src.applyUrl);
  if (!url.ok) errors.push({ field: "applyUrl", message: "신청 링크는 http:// 또는 https:// 주소만 등록할 수 있습니다." });

  const poster = cleanPoster(src.posterImageUrl);
  if (!poster.ok) {
    errors.push({
      field: "posterImageUrl",
      message: poster.reason === "size"
        ? "포스터 이미지가 800KB를 넘습니다. 캡처를 줄여 다시 올려 주세요."
        : "포스터는 JPG · PNG · WEBP 이미지만 올릴 수 있습니다."
    });
  }

  let roasterId = null;
  if (trusted) {
    const rid = str(src.roasterId, 60);
    roasterId = rid || null;
  }

  if (errors.length) return { ok: false, errors };

  /* 저장 크기 보호: MAX_POSTER_BYTES(=800KB)를 넘는 data URL 은 cleanPoster 가 이미 거부합니다.
     이 블록은 그 상수들이 나중에 따로 바뀌어도 저장 상한을 넘기지 않게 하는 이중 방어입니다. */
  let posterImageUrl = poster.value;
  let posterDropped = false;
  if (posterImageUrl && /^data:/i.test(posterImageUrl) && (poster.bytes || 0) > MAX_STORE_BYTES) {
    posterImageUrl = "";
    posterDropped = true;
  }

  return {
    ok: true,
    value: {
      category,
      title,
      hostName,
      roasterId,
      district,
      venue,
      startDate,
      endDate,
      /* 관리자 등록(trusted)은 주의·비고를 길게 남길 수 있게 320/160자, 공개 제보는 80자 그대로 */
      time: str(src.time, trusted ? 320 : 80),
      fee: str(src.fee, trusted ? 160 : 80),
      tags: tagsOf(src.tags),
      applyUrl: url.value,
      posterImageUrl
    },
    posterDropped
  };
}

export function newEventId(startDate) {
  const sd = isIsoDate(startDate) ? startDate : new Date().toISOString().slice(0, 10);
  const y = sd.slice(0, 4);
  const md = sd.slice(5, 7) + sd.slice(8, 10);
  let rnd = "";
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (let i = 0; i < 6; i++) rnd += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
  return "EVT-" + y + "-" + md + "-" + rnd;
}

export function rowToEvent(row) {
  if (!row) return null;
  let tags = [];
  try {
    const parsed = JSON.parse(row.tags_json || "[]");
    if (Array.isArray(parsed)) tags = parsed.map(String);
  } catch (e) {
    tags = [];
  }
  return {
    id: row.id,
    category: row.category,
    status: row.status,
    title: row.title,
    hostName: row.host_name,
    roasterId: row.roaster_id == null ? null : row.roaster_id,
    district: row.district,
    venue: row.venue,
    startDate: row.start_date,
    endDate: row.end_date,
    time: row.time || "",
    fee: row.fee || "",
    tags,
    applyUrl: row.apply_url || "",
    posterImageUrl: row.poster_image_url || "",
    createdAt: row.created_at
  };
}

export async function insertEvent(env, event, status) {
  const id = event.id || newEventId(event.startDate);
  const now = new Date().toISOString();
  const stmt = env.DB.prepare(
    `INSERT INTO ${TABLE}
      (id, category, status, title, host_name, roaster_id, district, venue,
       start_date, end_date, time, fee, tags_json, apply_url, poster_image_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    event.category,
    status,
    event.title,
    event.hostName,
    event.roasterId == null ? null : event.roasterId,
    event.district,
    event.venue,
    event.startDate,
    event.endDate,
    event.time || "",
    event.fee || "",
    JSON.stringify(event.tags || []),
    event.applyUrl || "",
    event.posterImageUrl || "",
    now
  );
  await stmt.run();
  return Object.assign({}, event, {
    id,
    status,
    roasterId: event.roasterId == null ? null : event.roasterId,
    createdAt: now
  });
}

/* ────────────────────────── 제보 빈도 제한 ────────────────────────── */

const MEM_RATE = new Map();

function clientIp(request) {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

export async function ipHashOf(request) {
  const raw = clientIp(request) + "|" + RATE_SALT;
  const bytes = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const arr = Array.from(new Uint8Array(digest));
  return arr.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * 10분 창에서 RATE_MAX 회까지 허용합니다.
 * D1 이 있으면 D1 기록을, 없으면 인메모리 기록을 씁니다(인메모리는 인스턴스 안에서만 유효).
 */
export async function checkRateLimit(env, ipHash) {
  const now = Date.now();
  const mem = MEM_RATE.get(ipHash);
  if (mem && now - mem.windowStart < RATE_WINDOW_MS && mem.count >= RATE_MAX) {
    return { limited: true, retryAfter: Math.max(1, Math.ceil((mem.windowStart + RATE_WINDOW_MS - now) / 1000)) };
  }

  if (dbReady(env)) {
    try {
      const row = await env.DB.prepare(
        `SELECT window_start, count FROM ${RATE_TABLE} WHERE ip_hash = ?`
      ).bind(ipHash).first();
      let count;
      if (!row || now - Number(row.window_start) >= RATE_WINDOW_MS) {
        await env.DB.prepare(
          `INSERT INTO ${RATE_TABLE} (ip_hash, window_start, count) VALUES (?, ?, 1)
           ON CONFLICT(ip_hash) DO UPDATE SET window_start = excluded.window_start, count = 1`
        ).bind(ipHash, now).run();
        count = 1;
      } else if (Number(row.count) >= RATE_MAX) {
        const retryAfter = Math.max(1, Math.ceil((Number(row.window_start) + RATE_WINDOW_MS - now) / 1000));
        MEM_RATE.set(ipHash, { windowStart: Number(row.window_start), count: Number(row.count) });
        return { limited: true, retryAfter };
      } else {
        await env.DB.prepare(
          `UPDATE ${RATE_TABLE} SET count = count + 1 WHERE ip_hash = ?`
        ).bind(ipHash).run();
        count = Number(row.count) + 1;
      }
      const winStart = (!row || now - Number(row.window_start) >= RATE_WINDOW_MS) ? now : Number(row.window_start);
      MEM_RATE.set(ipHash, { windowStart: winStart, count });
      if (MEM_RATE.size > 1000) MEM_RATE.clear();
      return { limited: false, remaining: Math.max(0, RATE_MAX - count) };
    } catch (e) {
      /* 테이블이 없거나 D1 오류 → 인메모리로 계속 */
      logEvent("warn", "rate_limit_d1_failed", Object.assign({ code: "rate_limit_memory_fallback" }, errInfo(e)));
    }
  }

  if (!mem || now - mem.windowStart >= RATE_WINDOW_MS) {
    MEM_RATE.set(ipHash, { windowStart: now, count: 1 });
    if (MEM_RATE.size > 1000) MEM_RATE.clear();
    return { limited: false, remaining: RATE_MAX - 1, memory: true };
  }
  mem.count += 1;
  if (mem.count > RATE_MAX) {
    return { limited: true, retryAfter: Math.max(1, Math.ceil((mem.windowStart + RATE_WINDOW_MS - now) / 1000)) };
  }
  return { limited: false, remaining: RATE_MAX - mem.count, memory: true };
}

/* ────────────────────────── 본체 ────────────────────────── */

export async function listApproved(env) {
  const res = await env.DB.prepare(
    `SELECT * FROM ${TABLE} WHERE status = 'approved' ORDER BY start_date ASC, created_at ASC`
  ).all();
  const rows = (res && res.results) || [];
  return rows.map(rowToEvent);
}

/* 포스터 data URL 이 저장 상한을 넘었는지 원문(JSON 문자열)에서 빠르게 봅니다. */
const POSTER_FIELD_RE = /"posterImageUrl"\s*:\s*"data:[^"]*/i;

function posterTooLargeInText(text) {
  const m = POSTER_FIELD_RE.exec(text);
  if (!m) return false;
  /* 공백은 cleanPoster 가 허용하는 것이므로 글자 수에서 빼고 셉니다. */
  return m[0].replace(/\s+/g, "").length > POSTER_DATA_CHARS;
}

/**
 * 요청 본문을 스트림으로 읽으며 상한을 넘으면 즉시 중단합니다(2026-12-24, 보안 Top 5).
 *  · 예전에는 request.text() 로 최대 6.5MB 를 다 읽고 나서 잘라 냈습니다.
 *  · 800KB 초과 포스터 data URL 이 들어오는 도중이면 나머지를 받지 않고 연결을 끊습니다.
 *  · request.body 스트림이 없는 환경(단위 테스트 목 등)은 text() 로 읽고 길이를 확인합니다.
 */
async function readJsonBody(request) {
  const len = parseInt(request.headers.get("content-length") || "0", 10);
  if (len && len > MAX_BODY_BYTES) return { tooLarge: true, bytes: len };

  let text = "";
  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    let lastScan = 0;
    try {
      for (;;) {
        const step = await reader.read();
        if (step.done) break;
        const piece = step.value instanceof Uint8Array ? step.value : new Uint8Array(step.value);
        total += piece.byteLength;
        text += decoder.decode(piece, { stream: true });
        if (text.length - lastScan >= 16 * 1024) {
          lastScan = text.length;
          if (posterTooLargeInText(text)) {
            try { await reader.cancel(); } catch (e) { /* 무시 */ }
            return { posterTooLarge: true, bytes: total };
          }
        }
        if (total > MAX_BODY_BYTES) {
          try { await reader.cancel(); } catch (e) { /* 무시 */ }
          return { tooLarge: true, bytes: total };
        }
      }
    } catch (e) {
      return { badStream: true };
    }
    text += decoder.decode();
  } else {
    text = await request.text();
    const bytes = new TextEncoder().encode(text).byteLength;
    if (posterTooLargeInText(text)) return { posterTooLarge: true, bytes };
    if (bytes > MAX_BODY_BYTES || text.length > MAX_BODY_BYTES) return { tooLarge: true, bytes };
  }

  if (posterTooLargeInText(text)) return { posterTooLarge: true };
  if (!text) return { data: {} };
  try {
    return { data: JSON.parse(text) };
  } catch (e) {
    return { badJson: true };
  }
}

/* ────────────────────────── Cloudflare Turnstile (환경변수 설정 시에만 켜짐) ────────────────────────── */

function turnstileConfigured(env) {
  return !!(env && typeof env.TURNSTILE_SECRET_KEY === "string" && env.TURNSTILE_SECRET_KEY.length >= 16);
}

async function verifyTurnstile(env, request, token) {
  const value = String(token == null ? "" : token).trim();
  if (!value) return { ok: false, reason: "missing_token" };
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", value.slice(0, 2048));
  const ip = clientIp(request);
  if (ip && ip !== "unknown") form.append("remoteip", ip);
  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, { method: "POST", body: form });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (data && data.success === true) return { ok: true };
    const codes = data && Array.isArray(data["error-codes"]) ? data["error-codes"].join(",") : "verify_failed";
    return { ok: false, reason: String(codes).slice(0, 120) };
  } catch (err) {
    return { ok: false, reason: "network", detail: errInfo(err) };
  }
}

async function handleGet(context) {
  const { env } = context;
  const ray = rayOf(context);
  if (!dbReady(env)) {
    logEvent("warn", "db_not_bound", { method: "GET", code: "fallback_no_db", ray });
    return json({
      ok: true,
      source: "fallback",
      dbBound: false,
      count: 0,
      events: [],
      message: "D1(coffee_events) 바인딩이 아직 없어 시드 데이터로 표시합니다."
    }, 200, { "cache-control": "no-store" });
  }
  try {
    const events = await listApproved(env);
    return json({
      ok: true,
      source: "db",
      dbBound: true,
      count: events.length,
      events
    }, 200, { "cache-control": "public, max-age=60" });
  } catch (err) {
    logEvent("error", "d1_read_failed", Object.assign({ method: "GET", code: "get_fallback", ray }, errInfo(err)));
    return json({
      ok: true,
      source: "fallback",
      dbBound: true,
      count: 0,
      events: [],
      message: "coffee_events 테이블을 읽지 못했습니다. migrations/0001_coffee_events.sql 을 적용해 주세요."
    }, 200, { "cache-control": "no-store" });
  }
}

async function handlePost(context) {
  const { request, env } = context;
  const ray = rayOf(context);

  const body = await readJsonBody(request);
  if (body.tooLarge) {
    logEvent("warn", "body_too_large", { code: "too_large", limit: MAX_BODY_BYTES, bytes: body.bytes || null, ray });
    return fail("too_large", "요청이 너무 큽니다. 포스터는 800KB 이하로 올려 주세요.", 413);
  }
  if (body.posterTooLarge) {
    logEvent("warn", "poster_too_large", { code: "poster_too_large", limit: MAX_POSTER_BYTES, bytes: body.bytes || null, ray });
    return fail("poster_too_large", "포스터 이미지가 800KB를 넘습니다. 캡처를 줄여 다시 올려 주세요.", 413);
  }
  if (body.badStream) {
    logEvent("warn", "body_stream_failed", { code: "bad_body", ray });
    return fail("bad_body", "요청 본문을 읽지 못했습니다.", 400);
  }
  if (body.badJson) {
    logEvent("warn", "bad_json", { code: "bad_body", ray });
    return fail("bad_body", "요청 본문이 올바른 JSON이 아닙니다.", 400);
  }

  let ipHash = "unknown";
  try {
    ipHash = await ipHashOf(request);
  } catch (e) {
    ipHash = "fallback";
    logEvent("warn", "ip_hash_failed", Object.assign({ ray }, errInfo(e)));
  }
  const rate = await checkRateLimit(env, ipHash);
  if (rate.limited) {
    logEvent("warn", "rate_limited", { code: "rate_limited", retryAfter: rate.retryAfter || 600, ray });
    return json({
      ok: false,
      code: "rate_limited",
      message: "짧은 시간에 너무 많이 제보하셨습니다. " + Math.ceil((rate.retryAfter || 60) / 60) + "분 뒤에 다시 시도해 주세요.",
      retryAfter: rate.retryAfter || 600
    }, 429, { "cache-control": "no-store", "retry-after": String(rate.retryAfter || 600) });
  }

  /* Turnstile: TURNSTILE_SECRET_KEY 가 설정된 배포에서만 토큰을 검증합니다(기본 꺼짐). */
  if (turnstileConfigured(env)) {
    const tv = await verifyTurnstile(env, request, body.data && body.data.turnstileToken);
    if (!tv.ok) {
      logEvent("warn", "turnstile_failed", { code: "captcha_failed", reason: tv.reason, ray });
      return fail("captcha_failed", "봇 확인에 실패했습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.", 403);
    }
  }

  const checked = validateEventInput(body.data, { trusted: false });
  if (!checked.ok) {
    logEvent("info", "validation_failed", { code: "invalid", fields: checked.errors.map((e) => e.field), ray });
    return fail("invalid", checked.errors[0].message, 400, { errors: checked.errors });
  }
  if (!dbReady(env)) {
    logEvent("error", "db_not_bound", { code: "db_not_bound", method: "POST", ray });
    return fail(
      "db_not_bound",
      "지금은 제보를 저장할 수 없습니다(D1 바인딩 전). 관리자에게 알려 주세요.",
      503
    );
  }

  const event = Object.assign({}, checked.value, { id: newEventId(checked.value.startDate) });
  try {
    let saved;
    try {
      saved = await insertEvent(env, event, "pending");
    } catch (err) {
      /* id 충돌이면 새 id 로 한 번 더 */
      saved = await insertEvent(env, Object.assign({}, event, { id: newEventId(event.startDate) }), "pending");
    }
    logEvent("info", "event_created", {
      eventId: saved.id,
      category: saved.category,
      status: "pending",
      posterDropped: checked.posterDropped === true,
      ray
    });
    return json({
      ok: true,
      id: saved.id,
      status: "pending",
      event: saved,
      posterDropped: checked.posterDropped === true,
      remaining: rate.remaining
    }, 201, { "cache-control": "no-store" });
  } catch (err) {
    const msg = String((err && err.message) || "");
    const noTable = /no such table|no such column/i.test(msg);
    logEvent(
      "error",
      noTable ? "d1_table_missing" : "d1_write_failed",
      Object.assign({ code: noTable ? "db_not_ready" : "db_error", ray }, errInfo(err))
    );
    if (noTable) {
      return fail(
        "db_not_ready",
        "지금은 제보를 저장할 수 없습니다(coffee_events 테이블 준비 전). 관리자에게 알려 주세요.",
        503
      );
    }
    return fail(
      "db_error",
      "제보를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
      500
    );
  }
}

export async function onRequest(context) {
  const request = context.request;
  try {
    const method = String(request.method || "GET").toUpperCase();
    if (method === "OPTIONS") return preflight(request);

    let response;
    if (method === "GET" || method === "HEAD") response = await handleGet(context);
    else if (method === "POST") response = await handlePost(context);
    else response = fail("method_not_allowed", "GET 또는 POST만 사용할 수 있습니다.", 405, { allow: "GET, HEAD, POST, OPTIONS" });

    return withCors(request, response);
  } catch (err) {
    logEvent("error", "unhandled_error", Object.assign({ ray: rayOf(context) }, errInfo(err)));
    return withCors(request, fail("server_error", "서버에서 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 500));
  }
}
