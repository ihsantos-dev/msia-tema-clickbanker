import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

const MAX_REQUEST_BYTES = 26 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_DATABASE_BYTES = 20 * 1024 * 1024;
const MAX_MEDIA_BYTES = 30 * 1024 * 1024;
const MAX_MEDIA_OBJECTS = 1000;
const MAX_ROWS_PER_TABLE = 10_000;
const MEDIA_PREFIXES = ['blog/', 'images/', 'products/', 'avatars/', 'site/'];

const TABLES = {
  products: { columns: ['slug','data_json','active','updated_at'], key: ['slug'] },
  affiliate_products: { columns: ['slug','data_json','enabled','updated_at'], key: ['slug'] },
  landing_pages: { columns: ['slug','product_slug','data_json','published','updated_at'], key: ['slug'] },
  subscribers: { columns: ['id','email','name','source','tags_json','subscribed_at','status'], key: ['id'] },
  email_sequence_sends: { columns: ['id','subscriber_id','sequence_key','sent_at','success','provider_message_id','error_message'], key: ['subscriber_id','sequence_key'] },
  app_settings: { columns: ['setting_key','setting_json','updated_at'], key: ['setting_key'] },
  redirects: { columns: ['from_path','to_url','status_code','enabled','updated_at'], key: ['from_path'] },
  clicks: { columns: ['id','product_slug','clicked_at','referer','user_agent'], key: ['id'] },
  blog_posts: { columns: ['slug','title','description','pub_date','updated_date','hero_image','category','author','draft','content_html','metadata_json','created_at','updated_at'], key: ['slug'] },
} as const;

type TableName = keyof typeof TABLES;
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

async function boundedMultipartRequest(request: Request): Promise<Request | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value.slice().buffer as ArrayBuffer);
    }
  } finally { reader.releaseLock(); }
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  return new Request(request.url, { method: request.method, headers, body: new Blob(chunks) });
}

function safeMediaKey(key: string) {
  const parts = key.split('/');
  return MEDIA_PREFIXES.some(prefix => key.startsWith(prefix)) &&
    parts.every(part => !!part && part !== '.' && part !== '..' && /^[a-zA-Z0-9._-]+$/.test(part));
}
function validImage(bytes: Uint8Array, mime: string) {
  const sig = String.fromCharCode(...bytes.slice(0, 12));
  if (mime === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216;
  if (mime === 'image/png') return bytes[0] === 137 && sig.slice(1, 4) === 'PNG';
  if (mime === 'image/gif') return sig.startsWith('GIF8');
  if (mime === 'image/webp') return sig.startsWith('RIFF') && sig.slice(8, 12) === 'WEBP';
  if (mime === 'image/avif') return sig.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(sig.slice(8, 12));
  return false;
}
function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function validateDatabase(database: unknown): { ok: boolean; error?: string; rows?: Record<string, any[]>; bytes?: number } {
  if (!isRecord(database)) return { ok: false, error: 'O backup não contém uma seção D1 válida.' };
  const names = Object.keys(database);
  if (names.length !== Object.keys(TABLES).length || names.some(name => !(name in TABLES))) {
    return { ok: false, error: 'O backup não contém exatamente as tabelas esperadas.' };
  }
  const rows: Record<string, any[]> = {};
  let bytes = 0;
  for (const table of Object.keys(TABLES) as TableName[]) {
    const value = database[table];
    if (!Array.isArray(value) || value.length > MAX_ROWS_PER_TABLE) {
      return { ok: false, error: `A tabela ${table} tem formato ou quantidade inválida.` };
    }
    const spec = TABLES[table] as { columns: readonly string[]; key: readonly string[] };
    for (const row of value) {
      if (!isRecord(row) || Object.keys(row).some(key => !spec.columns.includes(key)) ||
          spec.key.some(key => row[key] === undefined || row[key] === null)) {
        return { ok: false, error: `A tabela ${table} contém um registro inválido.` };
      }
      if (table === 'app_settings') {
        try {
          const parsed = JSON.parse(String(row.setting_json));
          if (!isRecord(parsed) && !Array.isArray(parsed) && parsed !== null && typeof parsed !== 'string' && typeof parsed !== 'number' && typeof parsed !== 'boolean') {
            return { ok: false, error: 'Uma configuração do backup é inválida.' };
          }
        } catch { return { ok: false, error: 'Uma configuração do backup contém JSON inválido.' }; }
      }
    }
    bytes += new TextEncoder().encode(JSON.stringify(value)).byteLength;
    if (bytes > MAX_DATABASE_BYTES) return { ok: false, error: 'Os dados D1 excedem 20 MB.' };
    rows[table] = value;
  }
  return { ok: true, rows, bytes };
}

export const POST: APIRoute = async ({ locals, request }) => {
  const env = (locals as any).runtime?.env ?? {};
  const db = env.DB, media = env.MEDIA;
  if (!db || !media) return json({ error: 'Bindings D1 e R2 são necessários para importar o backup.' }, 503);

  try {
    const limitedRequest = await boundedMultipartRequest(request);
    if (!limitedRequest) return json({ error: 'A requisição excede 26 MB ou está vazia.' }, 413);
    const form = await limitedRequest.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.zip')) return json({ error: 'Selecione um arquivo ZIP.' }, 400);
    if (file.size <= 0 || file.size > MAX_ARCHIVE_BYTES) return json({ error: 'O arquivo ZIP deve ter até 25 MB.' }, 413);
    const mode = String(form.get('mode') || 'preview');
    const conflict = String(form.get('conflict') || 'skip') === 'overwrite' ? 'overwrite' : 'skip';
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) return json({ error: 'Backup inválido: manifest.json não encontrado.' }, 400);
    const manifestSize = Number((manifestFile as any)._data?.uncompressedSize || 0);
    if (manifestSize <= 0 || manifestSize > 50 * 1024 * 1024) return json({ error: 'O manifesto excede o limite permitido.' }, 413);
    const manifest = JSON.parse(await manifestFile.async('string'));

    if (manifest?.version === 2) {
      return json({ error: 'Backup editorial v2 detectado. Esta versão completa aceita backups v3; mantenha o arquivo original e use a exportação v3 atualizada.' }, 400);
    }
    if (manifest?.version !== 3) return json({ error: 'Versão de backup não suportada.' }, 400);
    const checked = validateDatabase(manifest.database);
    if (!checked.ok || !checked.rows) return json({ error: checked.error || 'Dados D1 inválidos.' }, 400);

    if (!Array.isArray(manifest.media) || manifest.media.length > MAX_MEDIA_OBJECTS) {
      return json({ error: 'A lista de arquivos R2 é inválida ou excede 1.000 objetos.' }, 413);
    }
    const archiveFiles = Object.values(zip.files).filter((entry: any) => !entry.dir);
    if (archiveFiles.some((entry: any) => entry.name !== 'manifest.json' && !entry.name.startsWith('media/'))) {
      return json({ error: 'O ZIP contém arquivos fora das pastas permitidas.' }, 400);
    }
    const entries = archiveFiles.filter((entry: any) => entry.name.startsWith('media/')) as any[];
    if (entries.length !== manifest.media.length) return json({ error: 'A quantidade de arquivos R2 não corresponde ao manifesto.' }, 400);

    const mediaItems: Array<{ key: string; size: number; mime: string; bytes: Uint8Array }> = [];
    const listed = new Set<string>();
    let totalMediaBytes = 0;
    for (const item of manifest.media) {
      if (!isRecord(item) || typeof item.key !== 'string' || !safeMediaKey(item.key) ||
          !Number.isInteger(item.size) || item.size <= 0 || item.size > 8 * 1024 * 1024 ||
          !['image/jpeg','image/png','image/webp','image/gif','image/avif'].includes(item.contentType)) {
        return json({ error: 'O manifesto contém metadados de mídia inválidos.' }, 400);
      }
      const archiveName = `media/${item.key}`;
      if (listed.has(item.key)) return json({ error: 'O manifesto contém arquivos duplicados.' }, 400);
      listed.add(item.key);
      const entry = zip.file(archiveName);
      if (!entry || Number((entry as any)._data?.uncompressedSize || 0) !== item.size) {
        return json({ error: `O arquivo ${item.key} está ausente ou tem tamanho diferente do manifesto.` }, 400);
      }
      totalMediaBytes += item.size;
      if (totalMediaBytes > MAX_MEDIA_BYTES) return json({ error: 'Os arquivos R2 excedem 30 MB.' }, 413);
      const bytes = await entry.async('uint8array');
      if (bytes.byteLength !== item.size || !validImage(bytes, item.contentType)) {
        return json({ error: `O arquivo ${item.key} não passou na validação de imagem.` }, 415);
      }
      mediaItems.push({ key: item.key, size: item.size, mime: item.contentType, bytes });
    }
    if (entries.some(entry => !listed.has(entry.name.slice('media/'.length)))) {
      return json({ error: 'O ZIP contém mídia que não está declarada no manifesto.' }, 400);
    }

    const tablePreviews: Record<string, { total: number; existing: number }> = {};
    for (const table of Object.keys(TABLES) as TableName[]) {
      const spec = TABLES[table] as { columns: readonly string[]; key: readonly string[] };
      let existing = 0;
      for (const row of checked.rows[table]) {
        const where = spec.key.map(column => `${column} = ?`).join(' AND ');
        const found = await db.prepare(`SELECT 1 AS found FROM ${table} WHERE ${where} LIMIT 1`)
          .bind(...spec.key.map(column => row[column])).first();
        if (found) existing++;
      }
      tablePreviews[table] = { total: checked.rows[table].length, existing };
    }
    const imagePreviews = await Promise.all(mediaItems.map(async item => ({
      name: item.key, size: item.size, exists: !!(await media.head(item.key)),
    })));
    const totalSize = manifestSize + checked.bytes! + totalMediaBytes;
    if (mode !== 'apply') return json({
      manifest: { version: 3, exportedAt: manifest.exportedAt || null },
      tables: tablePreviews,
      posts: checked.rows.blog_posts.map(row => ({ name: row.slug, size: new TextEncoder().encode(row.content_html).byteLength, exists: tablePreviews.blog_posts && false })),
      images: imagePreviews,
      total_size: totalSize,
      exclusions: manifest.exclusions || [],
    });

    // R2 primeiro: se um upload falhar, o D1 ainda não terá referências novas.
    const imagesResult = [];
    for (const item of mediaItems) {
      const exists = !!(await media.head(item.key));
      if (exists && conflict === 'skip') {
        imagesResult.push({ name: item.key, size: item.size, exists, status: 'skipped' });
        continue;
      }
      await media.put(item.key, item.bytes, {
        httpMetadata: { contentType: item.mime, cacheControl: 'public, max-age=31536000, immutable' },
      });
      imagesResult.push({ name: item.key, size: item.size, exists, status: exists ? 'overwritten' : 'created' });
    }

    const tableResults: Record<string, { created: number; overwritten: number; skipped: number }> = {};
    const order = ['products','affiliate_products','subscribers','app_settings','redirects','clicks','blog_posts','landing_pages','email_sequence_sends'] as TableName[];
    for (const table of order) {
      const spec = TABLES[table] as { columns: readonly string[]; key: readonly string[] };
      const rows = checked.rows[table];
      const results = { created: 0, overwritten: 0, skipped: 0 };
      for (let offset = 0; offset < rows.length; offset += 50) {
        const statements = [];
        for (const row of rows.slice(offset, offset + 50)) {
          const where = spec.key.map(column => `${column} = ?`).join(' AND ');
          const existing = await db.prepare(`SELECT 1 AS found FROM ${table} WHERE ${where} LIMIT 1`)
            .bind(...spec.key.map(column => row[column])).first();
          if (existing && conflict === 'skip') { results.skipped++; continue; }
          const columns = spec.columns as readonly string[];
          const placeholders = columns.map(() => '?').join(',');
          const updates = columns.filter(column => !spec.key.includes(column))
            .map(column => `${column}=excluded.${column}`).join(',');
          const keyClause = spec.key.join(',');
          const sql = `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ON CONFLICT(${keyClause}) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`;
          statements.push(db.prepare(sql).bind(...columns.map(column => row[column] ?? null)));
          if (existing) results.overwritten++; else results.created++;
        }
        if (statements.length) await db.batch(statements);
      }
      tableResults[table] = results;
    }

    return json({
      manifest: { version: 3, exportedAt: manifest.exportedAt || null, applied: true },
      tables: tableResults,
      posts: [],
      images: imagesResult,
      total_size: totalSize,
      applied: true,
      note: 'Importação concluída. Se ocorreu falha durante uma etapa, execute novamente com a mesma política: a operação é idempotente por chave primária.',
    });
  } catch {
    return json({ error: 'Não foi possível processar o backup completo. Verifique o arquivo; a importação pode ter sido parcialmente aplicada se a falha ocorreu durante a restauração.' }, 400);
  }
};
