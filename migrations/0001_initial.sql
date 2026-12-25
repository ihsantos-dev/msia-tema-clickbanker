-- ClickBanker — Cloudflare D1 foundation
-- Personal data and operational records belong in D1, never in versioned JSON files.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS products (
 slug TEXT PRIMARY KEY, data_json TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS landing_pages (
 slug TEXT PRIMARY KEY, product_slug TEXT, data_json TEXT NOT NULL,
 published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 FOREIGN KEY (product_slug) REFERENCES products(slug) ON UPDATE CASCADE ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_landing_pages_published ON landing_pages(published,updated_at);
CREATE TABLE IF NOT EXISTS clicks (
 id INTEGER PRIMARY KEY AUTOINCREMENT, product_slug TEXT NOT NULL,
 clicked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 referer TEXT, user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_clicks_product_date ON clicks(product_slug,clicked_at DESC);
CREATE TABLE IF NOT EXISTS subscribers (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
 name TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'widget',
 tags_json TEXT NOT NULL DEFAULT '[]',
 subscribed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','unsubscribed'))
);
CREATE INDEX IF NOT EXISTS idx_subscribers_status_date ON subscribers(status,subscribed_at);
CREATE TABLE IF NOT EXISTS email_sequence_sends (
 id INTEGER PRIMARY KEY AUTOINCREMENT, subscriber_id INTEGER NOT NULL,
 sequence_key TEXT NOT NULL,
 sent_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 success INTEGER NOT NULL CHECK (success IN (0,1)),
 provider_message_id TEXT, error_message TEXT,
 UNIQUE (subscriber_id,sequence_key),
 FOREIGN KEY (subscriber_id) REFERENCES subscribers(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sequence_sends_date ON email_sequence_sends(sent_at DESC);
CREATE TABLE IF NOT EXISTS app_settings (
 setting_key TEXT PRIMARY KEY, setting_json TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS redirects (
 from_path TEXT PRIMARY KEY, to_url TEXT NOT NULL,
 status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301,302,307,308)),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS subscribe_rate_limits (
 ip_hash TEXT PRIMARY KEY, window_started_at INTEGER NOT NULL,
 request_count INTEGER NOT NULL DEFAULT 1
);
