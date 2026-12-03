-- Ideas live in the app too (2026-12-03): a video can be planned before anything is made. plan = its column on the
-- board (idea, writing, film), set by hand; it goes once Claude starts, and status is worked out again from then on.
-- A series is a name, an About every episode follows, and videos numbered in its order.

CREATE TABLE series (
  id TEXT PRIMARY KEY,
  page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  about TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

ALTER TABLE videos ADD COLUMN plan TEXT;
ALTER TABLE videos ADD COLUMN plan_pos REAL NOT NULL DEFAULT 0;
ALTER TABLE videos ADD COLUMN series_id TEXT REFERENCES series(id) ON DELETE SET NULL;
ALTER TABLE videos ADD COLUMN episode INTEGER;
ALTER TABLE videos ADD COLUMN planned_for TEXT;  -- a day, YYYY-MM-DD: when I mean to post it
