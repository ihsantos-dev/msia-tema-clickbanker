import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

const MAX_ROWS_PER_TABLE = 10_000;
const MAX_DATABASE_BYTES = 20 * 1024 * 1024;
const MAX_MEDIA_OBJECTS = 1_000;
const MAX_MEDIA_BYTES = 30 * 1024 * 1024;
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
  let setting: unknown;
  try { setting = JSON.parse(String(row.setting_json ?? 'null')); }
  catch { setting = null; }
  return { ...row, setting_json: JSON.stringify(redactSecrets(setting)) };
}

function safeMediaKey(key: string) {
  const parts = key.split('/');
  return MEDIA_PREFIXES.some(prefix => key.startsWith(prefix)) &&
    parts.every(part => !!part && part !== '.' && part !== '..' && /^[a-zA-Z0-9._-]+$/.test(part));
}

export const GET: APIRoute = async ({ locals, url }) => {
  const env = (locals as any).runtime?.env ?? {};
  const db = env.DB;
  const media = env.MEDIA;
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  if (!db || !media) return json({ error: 'Bindings D1 e R2 são necessários para exportar o backup completo.' }, 503);

  try {
    const database: Record<string, unknown[]> = {};
    let databaseBytes = 0;
    for (const table of TABLES) {
      const result = await db.prepare(`SELECT * FROM ${table} LIMIT ${MAX_ROWS_PER_TABLE + 1}`).all();
      const rows = (result.results ?? []) as Record<string, unknown>[];
      if (rows.length > MAX_ROWS_PER_TABLE) {
        return json({ error: `A tabela ${table} excede ${MAX_ROWS_PER_TABLE} registros. O backup foi cancelado para não gerar uma cópia incompleta.` }, 413);
      }
      const safeRows = table === 'app_settings' ? rows.map(safeSettingRow) : rows;
      database[table] = safeRows;
      databaseBytes += new TextEncoder().encode(JSON.stringify(safeRows)).byteLength;
      if (databaseBytes > MAX_DATABASE_BYTES) {
        return json({ error: 'Os dados do D1 excedem 20 MB. O backup foi cancelado para evitar uma cópia incompleta.' }, 413);
      }
    }

    const objects: Array<{ key: string; size: number; contentType: string }> = [];
    let cursor: string | undefined;
    let mediaBytes = 0;
    do {
      const page = await media.list({ cursor, limit: 1000 });
      for (const object of page.objects ?? []) {
        if (!safeMediaKey(object.key)) continue;
        if (objects.length >= MAX_MEDIA_OBJECTS) {
          return json({ error: 'O R2 contém mais de 1.000 arquivos permitidos. O backup foi cancelado para não omitir arquivos.' }, 413);
        }
        if (!Number.isFinite(object.size) || object.size <= 0 || object.size > 8 * 1024 * 1024) {
          return json({ error: `O arquivo ${object.key} tem tamanho inválido ou excede 8 MB.` }, 413);
        }
        mediaBytes += object.size;
        if (mediaBytes > MAX_MEDIA_BYTES) {
          return json({ error: 'Os arquivos do R2 excedem 30 MB. O backup foi cancelado para não omitir arquivos.' }, 413);
        }
        objects.push({
          key: object.key,
          size: object.size,
          contentType: object.httpMetadata?.contentType || 'application/octet-stream',
        });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);

    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({
      version: 3,
      exportedAt: new Date().toISOString(),
      scope: { tables: [...TABLES], mediaPrefixes: MEDIA_PREFIXES },
      database,
      media: objects,
      exclusions: ['admin_login_attempts', 'subscribe_rate_limits', 'Cloudflare Worker secrets'],
    }));

    let actualMediaBytes = 0;
    for (const item of objects) {
      const object = await media.get(item.key);
      if (!object) return json({ error: `O arquivo ${item.key} desapareceu durante a exportação. O backup foi cancelado.` }, 409);
      const bytes = await object.arrayBuffer();
      if (bytes.byteLength !== item.size) return json({ error: `O arquivo ${item.key} mudou durante a exportação. O backup foi cancelado.` }, 409);
      actualMediaBytes += bytes.byteLength;
      zip.file(`media/${item.key}`, bytes);
    }

    const archive = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 5 } });
    if (archive.byteLength > MAX_ARCHIVE_BYTES) {
      return json({ error: 'O ZIP completo excede 25 MB. Nenhum dado foi omitido; será necessário dividir o backup em partes em uma próxima etapa.' }, 413);
    }
    const site = (url.searchParams.get('site') || 'clickbanker').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || 'clickbanker';
    return new Response(archive, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${site}-backup-completo.zip"`,
        'Content-Length': String(archive.byteLength),
        'X-Backup-Version': '3',
        'X-Database-Tables': String(TABLES.length),
        'X-Database-Rows': String(Object.values(database).reduce((sum, rows) => sum + rows.length, 0)),
        'X-Media-Count': String(objects.length),
        'X-Media-Bytes': String(actualMediaBytes),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return json({ error: 'Não foi possível gerar o backup completo. Nenhum dado foi alterado.' }, 500);
  }
};
