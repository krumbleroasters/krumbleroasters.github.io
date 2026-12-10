-- 0001_coffee_events.sql — 커피행사달력(coffee_events) 스키마
--
-- 적용:
--   wrangler d1 create oncoffeelog              # 처음 한 번 (database_id 를 wrangler.toml 에 넣습니다)
--   wrangler d1 execute oncoffeelog --remote --file migrations/0001_coffee_events.sql
--   wrangler d1 execute oncoffeelog --remote --file migrations/0002_seed_coffee_events.sql
--
-- Cloudflare Pages 바인딩: Settings → Functions → D1 database bindings → 변수 이름 DB

CREATE TABLE IF NOT EXISTS coffee_events (
  id               TEXT PRIMARY KEY,
  category         TEXT NOT NULL CHECK (category IN ('cupping', 'competition')),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  title            TEXT NOT NULL,
  host_name        TEXT NOT NULL,
  roaster_id       TEXT,
  district         TEXT NOT NULL,
  venue            TEXT NOT NULL,
  start_date       TEXT NOT NULL,            -- YYYY-MM-DD
  end_date         TEXT NOT NULL,            -- YYYY-MM-DD (하루짜리는 start_date 와 같음)
  time             TEXT NOT NULL DEFAULT '',
  fee              TEXT NOT NULL DEFAULT '',
  tags_json        TEXT NOT NULL DEFAULT '[]',
  apply_url        TEXT NOT NULL DEFAULT '',
  poster_image_url TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL
);

-- 공개 목록은 status = 'approved' 를 날짜순으로 읽습니다 (달력·목록·아카이브 모두)
CREATE INDEX IF NOT EXISTS idx_coffee_events_status_dates
  ON coffee_events (status, start_date, end_date);

-- 관리자 화면의 상태별 정렬(검수 대기 먼저)
CREATE INDEX IF NOT EXISTS idx_coffee_events_status_created
  ON coffee_events (status, created_at);

-- IP 해시 기반 제보 빈도 제한 (10분에 5회)
CREATE TABLE IF NOT EXISTS coffee_event_rate_limits (
  ip_hash      TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,             -- ms epoch
  count        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_coffee_event_rate_window
  ON coffee_event_rate_limits (window_start);
