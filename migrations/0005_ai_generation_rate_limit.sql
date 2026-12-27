-- Protect the Workers AI quota from accidental repeated article generation.
-- One shared admin budget: at most 3 generation jobs in a rolling fixed hour window.
CREATE TABLE IF NOT EXISTS ai_generation_limits (
  scope TEXT PRIMARY KEY CHECK (scope = 'admin'),
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 1)
);
