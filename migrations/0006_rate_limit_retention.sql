-- Keep hashed-IP rate-limit state bounded and searchable for expiry cleanup.
-- Both endpoints retain only the most recent 24 hours of per-IP counters.
CREATE INDEX IF NOT EXISTS idx_subscribe_rate_limits_window
  ON subscribe_rate_limits(window_started_at);
CREATE INDEX IF NOT EXISTS idx_admin_login_attempts_window
  ON admin_login_attempts(window_started_at);
