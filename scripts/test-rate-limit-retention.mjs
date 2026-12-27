import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';

const db = new DatabaseSync(':memory:');
for (const path of [
  '../migrations/0001_initial.sql',
  '../migrations/0004_admin_login_rate_limit.sql',
  '../migrations/0006_rate_limit_retention.sql',
]) {
  db.exec(await readFile(new URL(path, import.meta.url), 'utf8'));
}

const now = 1_800_000_000;
const cutoff = now - 24 * 60 * 60;

db.prepare('INSERT INTO subscribe_rate_limits (ip_hash, window_started_at, request_count) VALUES (?, ?, ?)').run('old-subscribe', cutoff - 1, 11);
db.prepare('INSERT INTO subscribe_rate_limits (ip_hash, window_started_at, request_count) VALUES (?, ?, ?)').run('recent-subscribe', cutoff + 1, 2);
db.prepare('INSERT INTO admin_login_attempts (ip_hash, window_started_at, attempt_count) VALUES (?, ?, ?)').run('old-login', cutoff - 1, 10);
db.prepare('INSERT INTO admin_login_attempts (ip_hash, window_started_at, attempt_count) VALUES (?, ?, ?)').run('recent-login', cutoff + 1, 3);

db.prepare('DELETE FROM subscribe_rate_limits WHERE window_started_at < ?').run(cutoff);
db.prepare('DELETE FROM admin_login_attempts WHERE window_started_at < ?').run(cutoff);

assert.equal(db.prepare('SELECT COUNT(*) AS count FROM subscribe_rate_limits').get().count, 1);
assert.equal(db.prepare('SELECT ip_hash FROM subscribe_rate_limits').get().ip_hash, 'recent-subscribe');
assert.equal(db.prepare('SELECT COUNT(*) AS count FROM admin_login_attempts').get().count, 1);
assert.equal(db.prepare('SELECT ip_hash FROM admin_login_attempts').get().ip_hash, 'recent-login');

console.log('Rate-limit retention passed: expired IP hashes removed; recent counters preserved.');
db.close();
