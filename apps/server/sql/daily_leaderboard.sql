-- apps/server/sql/daily_leaderboard.sql
CREATE TABLE IF NOT EXISTS daily_leaderboard (
  date_key       VARCHAR(10)  NOT NULL,
  player_id      VARCHAR(64)  NOT NULL,
  display_name   VARCHAR(20)  NOT NULL,
  lap_time_ms    INTEGER      NOT NULL,
  sector_times   JSONB        NOT NULL,
  compound       VARCHAR(10)  NOT NULL,
  ghost_frames   JSONB        NULL,
  submitted_at   BIGINT       NOT NULL,
  PRIMARY KEY (date_key, player_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_leaderboard_rank
  ON daily_leaderboard (date_key, lap_time_ms ASC);