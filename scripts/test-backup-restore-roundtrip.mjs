import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import JSZip from 'jszip';
import { GET as exportBackup } from '../src/pages/api/admin/export.ts';
import { POST as importBackup } from '../src/pages/api/admin/import.ts';

class TestD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON');
  }
  exec(sql) { this.sqlite.exec(sql); }
  prepare(sql) {
    const db = this.sqlite;
    let values = [];
    const statement = {
      bind(...args) { values = args; return statement; },
      all() { return { results: db.prepare(sql).all(...values) }; },
      first() { return db.prepare(sql).get(...values) ?? null; },
      run() { return db.prepare(sql).run(...values); },
    };
    return statement;
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  close() { this.sqlite.close(); }
}

class TestR2 {
  constructor() { this.objects = new Map(); }
  async put(key, body, options = {}) {
    const bytes = body instanceof Uint8Array ? new Uint8Array(body) : new Uint8Array(body);
    this.objects.set(key, {
      bytes,
      httpMetadata: options.httpMetadata || {},
      httpEtag: 'etag-' + key,
    });
  }
  async get(key) {
    const item = this.objects.get(key);
    if (!item) return null;
    const bytes = new Uint8Array(item.bytes);
    return {
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      httpMetadata: item.httpMetadata,
      httpEtag: item.httpEtag,
    };
  }
  async head(key) { return this.objects.has(key) ? { key } : null; }
  async list({ cursor, limit = 1000 } = {}) {
    const keys = [...this.objects.keys()].sort();
    const start = cursor ? Number(cursor) : 0;
    const selected = keys.slice(start, start + limit);
    const objects = selected.map(key => ({
      key,
      size: this.objects.get(key).bytes.byteLength,
      httpMetadata: this.objects.get(key).httpMetadata,
    }));
    const next = start + selected.length;
    return { objects, truncated: next < keys.length, cursor: next < keys.length ? String(next) : undefined };
  }
}

async function createDb() {
  const db = new TestD1();
  for (const name of [
    '0001_initial.sql',
    '0002_blog_posts.sql',
    '0003_affiliate_products.sql',
    '0004_admin_login_rate_limit.sql',
  ]) {
    db.exec(await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8'));
  }
  return db;
}

function envFor(DB, MEDIA) { return { DB, MEDIA }; }

async function postImport(DB, MEDIA, zipBytes, mode = 'preview', conflict = 'skip') {
  const form = new FormData();
  form.set('file', new File([zipBytes], 'clickbanker-backup.zip', { type: 'application/zip' }));
  form.set('mode', mode);
  form.set('conflict', conflict);
  const request = new Request('https://test.local/api/admin/import', { method: 'POST', body: form });
  return importBackup({ locals: { runtime: { env: envFor(DB, MEDIA) } }, request });
}

const sourceDb = await createDb();
const targetDb = await createDb();
const conflictDb = await createDb();
const sourceR2 = new TestR2();
const targetR2 = new TestR2();
const conflictR2 = new TestR2();

try {
  sourceDb.prepare('INSERT INTO products(slug,data_json,active) VALUES(?,?,?)')
    .run?.();
} catch {}

sourceDb.prepare('INSERT INTO products(slug,data_json,active) VALUES(?,?,?)')
  .bind('produto-teste', JSON.stringify({ title: 'Produto de teste' }), 1).run();
sourceDb.prepare('INSERT INTO affiliate_products(slug,data_json,enabled) VALUES(?,?,?)')
  .bind('afiliado-teste', JSON.stringify({ title: 'Afiliado de teste' }), 1).run();
sourceDb.prepare('INSERT INTO landing_pages(slug,product_slug,data_json,published) VALUES(?,?,?,?)')
  .bind('pagina-teste', 'produto-teste', JSON.stringify({ title: 'Página' }), 1).run();
sourceDb.prepare('INSERT INTO subscribers(id,email,name,source,tags_json,status) VALUES(?,?,?,?,?,?)')
  .bind(42, 'teste@example.invalid', 'Teste', 'fixture', '[]', 'active').run();
sourceDb.prepare('INSERT INTO email_sequence_sends(id,subscriber_id,sequence_key,success) VALUES(?,?,?,?)')
  .bind(91, 42, 'boas-vindas', 1).run();
sourceDb.prepare('INSERT INTO app_settings(setting_key,setting_json) VALUES(?,?)')
  .bind('siteConfig', JSON.stringify({ name: 'ClickBanker', apiKey: 'NAO_DEVE_EXPORTAR_123', contact: { email: 'contato@example.invalid' } })).run();
sourceDb.prepare('INSERT INTO redirects(from_path,to_url,status_code,enabled) VALUES(?,?,?,?)')
  .bind('/antigo', 'https://example.invalid/novo', 301, 1).run();
sourceDb.prepare('INSERT INTO clicks(id,product_slug,referer,user_agent) VALUES(?,?,?,?)')
  .bind(71, 'produto-teste', 'https://origem.invalid', 'test-agent').run();
sourceDb.prepare('INSERT INTO blog_posts(slug,title,pub_date,draft,content_html) VALUES(?,?,?,?,?)')
  .bind('artigo-teste', 'Artigo de teste', '2026-12-26T00:00:00.000Z', 1, '<p>Rascunho</p>').run();

const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,1,2,3,4]);
await sourceR2.put('images/fixture.png', png, {
  httpMetadata: { contentType: 'image/png', cacheControl: 'public, max-age=31536000, immutable' },
});

const exportResponse = await exportBackup({
  locals: { runtime: { env: envFor(sourceDb, sourceR2) } },
  url: new URL('https://test.local/api/admin/export'),
});
assert.equal(exportResponse.status, 200, 'export must return HTTP 200');
const backup = new Uint8Array(await exportResponse.arrayBuffer());
const zip = await JSZip.loadAsync(backup);
const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
assert.equal(manifest.version, 3);
assert.equal(manifest.counts.tables.clicks, 1);
assert.equal(manifest.media.length, 1);
assert.equal(JSON.stringify(manifest).includes('NAO_DEVE_EXPORTAR_123'), false, 'secret-like settings must be redacted');

const preview = await postImport(targetDb, targetR2, backup, 'preview');
assert.equal(preview.status, 200, 'preview must succeed');
const previewBody = await preview.json();
assert.equal(previewBody.tables.clicks.total, 1);
assert.equal(previewBody.images.length, 1);

const applied = await postImport(targetDb, targetR2, backup, 'apply');
assert.equal(applied.status, 200, 'restore must succeed');
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM products').first().n, 1);
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM landing_pages').first().n, 1);
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM subscribers').first().n, 1);
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM email_sequence_sends').first().n, 1);
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM clicks').first().n, 1);
assert.equal(targetDb.prepare('SELECT id FROM clicks').first().id, 71, 'click IDs must be preserved');
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM blog_posts').first().n, 1);
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM redirects').first().n, 1);
const restoredSettings = JSON.parse(targetDb.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind('siteConfig').first().setting_json);
assert.equal(restoredSettings.apiKey, undefined, 'redacted secret must not return');
assert.equal((await targetR2.get('images/fixture.png')).httpEtag, 'etag-images/fixture.png');

const repeated = await postImport(targetDb, targetR2, backup, 'apply', 'skip');
assert.equal(repeated.status, 200, 'repeat restore with skip must succeed');
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM clicks').first().n, 1, 'repeat restore must not duplicate clicks');
assert.equal(targetDb.prepare('SELECT COUNT(*) AS n FROM email_sequence_sends').first().n, 1, 'repeat restore must not duplicate sequence sends');

const tamperedZip = await JSZip.loadAsync(backup);
manifest.databaseSha256 = '0'.repeat(64);
tamperedZip.file('manifest.json', JSON.stringify(manifest));
const tampered = await tamperedZip.generateAsync({ type: 'uint8array' });
const rejected = await postImport(targetDb, targetR2, tampered, 'preview');
assert.equal(rejected.status, 400, 'tampered database checksum must be rejected');

conflictDb.prepare('INSERT INTO subscribers(id,email,name,source,tags_json,status) VALUES(?,?,?,?,?,?)')
  .bind(7, 'teste@example.invalid', 'Outro ID', 'fixture', '[]', 'active').run();
const identityConflict = await postImport(conflictDb, conflictR2, backup, 'preview');
assert.equal(identityConflict.status, 409, 'subscriber identity mismatch must be rejected');

console.log('Backup v3 round-trip passed: export, preview, restore, repeat-restore idempotency, redaction, R2 media, checksum rejection, subscriber conflict.');
sourceDb.close();
targetDb.close();
conflictDb.close();
