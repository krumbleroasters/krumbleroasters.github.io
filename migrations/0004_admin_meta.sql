-- 0004_admin_meta.sql — 관리자 세션 버전·비밀번호 지문(admin_meta)
--
--   session_version(tv)   : 관리자 쿠키 payload 의 tv 와 인증 때마다 비교합니다.
--                           비밀번호(ADMIN_PASSWORD / ADMIN_PASSWORD_HASH)가 바뀌거나
--                           로그아웃하면 1 올라가 기존 세션(최대 30일 기억하기 포함)이 즉시 무효화됩니다.
--   password_fingerprint  : ADMIN_PASSWORD(_HASH) 변경 감지용 HMAC 지문(비밀번호 원문은 저장하지 않음)
--
-- 적용(선택):  wrangler d1 execute oncoffeelog --remote --file migrations/0004_admin_meta.sql
--   이 파일을 따로 적용하지 않아도 functions/api/admin.js 가 첫 사용 때
--   CREATE TABLE IF NOT EXISTS 로 같은 테이블을 스스로 만듭니다.

CREATE TABLE IF NOT EXISTS admin_meta (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO admin_meta (key, value, updated_at)
VALUES ('session_version', '1', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
