CREATE TABLE IF NOT EXISTS blog_posts (
 slug TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 pub_date TEXT NOT NULL, updated_date TEXT, hero_image TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
 draft INTEGER NOT NULL DEFAULT 1 CHECK (draft IN (0,1)),
 content_html TEXT NOT NULL, metadata_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_blog_posts_public_date ON blog_posts(draft,pub_date DESC);
CREATE INDEX IF NOT EXISTS idx_blog_posts_category ON blog_posts(category,draft,pub_date DESC);