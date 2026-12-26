import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

const MAX_ROWS_PER_TABLE = 10_000;
const MAX_DATABASE_BYTES = 20 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MEDIA_PREFIXES = ['blog/', 'images/', 'products/', 'avatars/', 'site/'];

// Apenas tabelas de negócio. Rate limits e tentativas de login são efêmeros
// e não são necessários para recuperar o conteúdo/funcionamento do site.
const TABLES = [
  'products', 'affiliate_products', 'landing_pages', 'subscribers',
  'email_sequence_sends', 'app_settings', 'redirects', 'clicks', 'blog_posts',
] as const;

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (/(?:api.?key|secret|token|password|authorization|credential|private.?key|access.?key)/i.test(key)) continue;
    result[key] = redactSecrets(item);
  }
  return result;
}

function safeSettingRow(row: Record<string, unknown>) {
  if (/(?:api.?key|secret|token|password|credential|private.?key|access.?key)/i.test(String(row.setting_key || ''))) return null;
  let setting: unknown;
  try { setting = JSON.parse(String(row.setting_json ?? 'null')); }
  catch { return null; }
  const sanitized = JSON.stringify(redactSecrets(setting));
  // Alguns segredos podem estar embutidos em strings de configuração, não em campos nomeados.
  if (/(?:-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})/i.test(sanitized)) return null;
  return { ...row, setting_json: sanitized };
}

async function sha256(bytes: ArrayBuffer | Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', bytes instanceof Uint8Array ? bytes : bytes);
  return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, '0')).join('');
}

function safeMediaKey(key: string) {
  const parts = key.split('/');
  return MEDIA_PREFIXES.some(prefix => key.startsWith(prefix)) &&
    parts.every(part => !!part && part !== '.' && part !== '..' && /^[a-zA-Z0-9._-]+$/.test(part));
}

export const GET: APIRoute = async ({ locals, url }) => {
  const env = (locals as any).runtime?.env ?? {};
  const db = env.DB;
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  if (!db) return json({ error: 'Binding D1 não configurado.' }, 503);

  try {
    const database: Record<string, unknown[]> = {};
    let databaseBytes = 0;
    let redactedSettings = 0;
    for (const table of TABLES) {
      const result = await db.prepare(`SELECT * FROM ${table} LIMIT ${MAX_ROWS_PER_TABLE + 1}`).all();
      const rows = (result.results ?? []) as Record<string, unknown>[];
      if (rows.length > MAX_ROWS_PER_TABLE) {
        return json({ error: `A tabela ${table} excede ${MAX_ROWS_PER_TABLE} registros. O backup foi cancelado para não gerar uma cópia incompleta.` }, 413);
      }
      const safeRows = table === 'app_settings' ? rows.map(safeSettingRow).filter(Boolean) : rows;
      if (table === 'app_settings') redactedSettings += rows.length - safeRows.length;
      database[table] = safeRows;
      databaseBytes += new TextEncoder().encode(JSON.stringify(safeRows)).byteLength;
      if (databaseBytes > MAX_DATABASE_BYTES) {
        return json({ error: 'Os dados do D1 excedem 20 MB. O backup foi cancelado para evitar uma cópia incompleta.' }, 413);
      }
    }

    // Backup D1-only: mídia externa/estática não é copiada nem incluída.
    const objects: Array<{ key: string; size: number; contentType: string; etag: string; cacheControl: string; sha256: string }> = [];

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({
      version: 4,
      exportedAt: new Date().toISOString(),
      schemaVersion: '0004_admin_login_rate_limit',
      scope: { tables: [...TABLES], mediaIncluded: false },
      counts: {
        tables: Object.fromEntries(Object.entries(database).map(([table, rows]) => [table, rows.length])),
        mediaByPrefix: Object.fromEntries(MEDIA_PREFIXES.map(prefix => [prefix.slice(0, -1), objects.filter(item => item.key.startsWith(prefix)).length])),
      },
      database,
      databaseSha256: await sha256(new TextEncoder().encode(JSON.stringify(database))),
      redactedSettings,
      media: objects,
      exclusions: ['imagens e arquivos de mídia (não incluídos neste backup D1-only)', 'admin_login_attempts', 'subscribe_rate_limits', 'Cloudflare Worker secrets'],
    }));

    const actualMediaBytes = 0;

    const archive = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 5 } });
    if (archive.byteLength > MAX_ARCHIVE_BYTES) {
      return json({ error: 'O ZIP completo excede 25 MB. Nenhum dado foi omitido; será necessário dividir o backup em partes em uma próxima etapa.' }, 413);
    }
    const site = (url.searchParams.get('site') || 'clickbanker').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || 'clickbanker';
    return new Response(archive, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${site}-backup-d1.zip"`,
        'Content-Length': String(archive.byteLength),
        'X-Backup-Version': '4',
        'X-Database-Tables': String(TABLES.length),
        'X-Database-Rows': String(Object.values(database).reduce((sum, rows) => sum + rows.length, 0)),
        'X-Media-Count': '0',
        'X-Media-Bytes': '0',
        'X-Redacted-Settings': String(redactedSettings),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return json({ error: 'Não foi possível gerar o backup D1-only. Nenhum dado foi alterado.' }, 500);
  }
};
