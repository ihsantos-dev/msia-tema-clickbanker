CREATE TABLE IF NOT EXISTS affiliate_products (
  slug TEXT PRIMARY KEY,
  data_json TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_affiliate_products_enabled ON affiliate_products(enabled, updated_at DESC);
