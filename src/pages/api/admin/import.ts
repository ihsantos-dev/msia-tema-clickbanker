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
async function sha256(bytes: ArrayBuffer | Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(value => value.toString(16).padStart(2, '0')).join('');
}
function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (/(?:api.?key|secret|token|password|authorization|credential|private.?key|access.?key)/i.test(key)) continue;
    result[key] = redactSecrets(item);
  }
  return result;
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
          spec.columns.some(key => !(key in row)) ||
          Object.values(row).some(value => !(value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)))) ||
          spec.key.some(key => row[key] === undefined || row[key] === null)) {
        return { ok: false, error: `A tabela ${table} contém um registro inválido.` };
      }
      if (table === 'app_settings') {
        if (/(?:api.?key|secret|token|password|credential|private.?key|access.?key)/i.test(String(row.setting_key || ''))) {
          return { ok: false, error: 'O backup contém uma chave de configuração sensível que não pode ser restaurada.' };
        }
        try {
          const parsed = JSON.parse(String(row.setting_json));
          const sanitized = JSON.stringify(redactSecrets(parsed));
          if (/(?:-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._-]{12,}|sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16})/i.test(sanitized)) {
            return { ok: false, error: 'Uma configuração contém um valor com aparência de credencial; ela foi rejeitada.' };
          }
          row.setting_json = sanitized;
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
  if (!db) return json({ error: 'Binding D1 não configurado.' }, 503);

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
      if (!media) return json({ error: 'Este backup antigo inclui imagens R2. A restauração de mídia não está disponível no modo sem R2.' }, 503);
      if (!Array.isArray(manifest.posts) || manifest.posts.length > 1000 ||
          !manifest.posts.every((post: any) => isRecord(post) && typeof post.slug === 'string' &&
            /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.slug) && post.slug.length <= 180 &&
            typeof post.title === 'string' && post.title.trim() && post.title.length <= 240 &&
            typeof post.content === 'string' && post.content.trim() && post.content.length <= 500000 &&
            Number.isFinite(new Date(post.pubDate).getTime())) ||
          new Set(manifest.posts.map((post: any) => post.slug)).size !== manifest.posts.length) {
        return json({ error: 'Backup editorial v2 contém artigos inválidos ou slugs duplicados.' }, 400);
      }
      const files = Object.values(zip.files).filter((entry: any) => !entry.dir);
      if (files.some((entry: any) => entry.name !== 'manifest.json' && !entry.name.startsWith('media/'))) {
        return json({ error: 'O ZIP v2 contém arquivos fora das pastas permitidas.' }, 400);
      }
      const images: Array<{ key: string; size: number; mime: string; bytes: Uint8Array }> = [];
      let totalSize = manifestSize;
      for (const entry of files.filter((item: any) => item.name.startsWith('media/')) as any[]) {
        const key = entry.name.slice('media/'.length);
        const ext = key.split('.').pop()?.toLowerCase();
        const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' } as Record<string,string>)[ext || ''];
        if (!safeMediaKey(key) || !mime) return json({ error: 'O backup v2 contém caminho ou formato de imagem inválido.' }, 400);
        const size = Number(entry._data?.uncompressedSize || 0);
        if (size <= 0 || size > 8 * 1024 * 1024) return json({ error: 'Uma imagem v2 excede 8 MB.' }, 413);
        totalSize += size;
        if (totalSize > 50 * 1024 * 1024) return json({ error: 'O backup v2 excede 50 MB descompactados.' }, 413);
        const bytes = await entry.async('uint8array');
        if (!validImage(bytes, mime)) return json({ error: 'Uma imagem do backup v2 é inválida.' }, 415);
        images.push({ key, size, mime, bytes });
      }
      const postBytes = manifest.posts.reduce((sum: number, post: any) => sum + post.content.length * 4, 0);
      if (postBytes > 20 * 1024 * 1024 || images.length > 1000) return json({ error: 'O backup editorial v2 excede os limites.' }, 413);
      const postItems = await Promise.all(manifest.posts.map(async (post: any) => ({
        name: post.slug,
        size: new TextEncoder().encode(post.content).byteLength,
        exists: !!(await db.prepare('SELECT 1 FROM blog_posts WHERE slug=?').bind(post.slug).first()),
        post,
      })));
      const imagePreviews = await Promise.all(images.map(async image => ({
        name: image.key, size: image.size, exists: !!(await media.head(image.key)),
      })));
      if (mode !== 'apply') return json({
        manifest: { version: 2, exportedAt: manifest.exportedAt || null },
        posts: postItems.map(({ name, size, exists }) => ({ name, size, exists })),
        images: imagePreviews, total_size: totalSize + postBytes,
      });
      const imagesResult = [];
      for (const item of images) {
        const exists = !!(await media.head(item.key));
        if (exists && conflict === 'skip') { imagesResult.push({ name: item.key, size: item.size, exists, status: 'skipped' }); continue; }
        await media.put(item.key, item.bytes, { httpMetadata: { contentType: item.mime, cacheControl: 'public, max-age=31536000, immutable' } });
        imagesResult.push({ name: item.key, size: item.size, exists, status: exists ? 'overwritten' : 'created' });
      }
      const statements = [];
      const postsResult = [];
      for (const item of postItems) {
        if (item.exists && conflict === 'skip') { postsResult.push({ name: item.name, size: item.size, exists: true, status: 'skipped' }); continue; }
        const post = item.post;
        statements.push(db.prepare(
          "INSERT INTO blog_posts(slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(slug) DO UPDATE SET title=excluded.title,description=excluded.description,pub_date=excluded.pub_date,updated_date=excluded.updated_date,hero_image=excluded.hero_image,category=excluded.category,author=excluded.author,draft=excluded.draft,content_html=excluded.content_html,metadata_json=excluded.metadata_json,updated_at=excluded.updated_at"
        ).bind(post.slug,post.title.trim(),String(post.description||''),new Date(post.pubDate).toISOString(),post.updatedDate ? new Date(post.updatedDate).toISOString() : null,String(post.heroImage||''),String(post.category||''),String(post.author||''),post.draft===true?1:0,post.content,JSON.stringify(post.metadata||{})));
        postsResult.push({ name: item.name, size: item.size, exists: item.exists, status: item.exists ? 'overwritten' : 'created' });
      }
      for (let offset = 0; offset < statements.length; offset += 50) await db.batch(statements.slice(offset, offset + 50));
      return json({ manifest: { version: 2, exportedAt: manifest.exportedAt || null, applied: true }, posts: postsResult, images: imagesResult, total_size: totalSize + postBytes, applied: true });
    }
    if (![3, 4].includes(manifest?.version) || manifest.schemaVersion !== '0004_admin_login_rate_limit') return json({ error: 'Versão de backup ou esquema D1 não suportado.' }, 400);
    if (typeof manifest.databaseSha256 !== 'string' || await sha256(new TextEncoder().encode(JSON.stringify(manifest.database))) !== manifest.databaseSha256) {
      return json({ error: 'A verificação SHA-256 dos dados D1 falhou. O backup pode estar corrompido.' }, 400);
    }
    const checked = validateDatabase(manifest.database);
    if (!checked.ok || !checked.rows) return json({ error: checked.error || 'Dados D1 inválidos.' }, 400);
    if (!isRecord(manifest.counts) || !isRecord(manifest.counts.tables) ||
        (Object.keys(TABLES) as string[]).some(table => manifest.counts.tables[table] !== checked.rows![table].length)) {
      return json({ error: 'As contagens do manifesto não correspondem aos dados D1.' }, 400);
    }

    if (manifest.version === 4) {
      if (!Array.isArray(manifest.media) || manifest.media.length !== 0) {
        return json({ error: 'O backup D1-only não pode conter arquivos de mídia.' }, 400);
      }
      const archiveFiles = Object.values(zip.files).filter((entry: any) => !entry.dir);
      if (archiveFiles.some((entry: any) => entry.name !== 'manifest.json')) {
        return json({ error: 'O ZIP D1-only contém arquivos fora do manifesto.' }, 400);
      }
      for (const subscriber of checked.rows.subscribers) {
        const existing = await db.prepare('SELECT id, email FROM subscribers WHERE id = ? OR email = ? COLLATE NOCASE LIMIT 1')
          .bind(subscriber.id, subscriber.email).first();
        if (existing && (Number(existing.id) !== Number(subscriber.id) || String(existing.email).toLowerCase() !== String(subscriber.email).toLowerCase())) {
          return json({ error: 'O backup contém um inscrito cujo ID/e-mail conflita com outro registro no destino. Restaure em um D1 vazio ou reconcilie os inscritos antes.' }, 409);
        }
      }
      const tablePreviews: Record<string, { total: number; existing: number }> = {};
      for (const table of Object.keys(TABLES) as TableName[]) {
        const count = await db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first();
        tablePreviews[table] = { total: checked.rows[table].length, existing: Number((count as any)?.total || 0) };
      }
      const totalSize = manifestSize + checked.bytes!;
      if (mode !== 'apply') return json({
        manifest: { version: 4, exportedAt: manifest.exportedAt || null },
        tables: tablePreviews,
        posts: checked.rows.blog_posts.map(row => ({ name: row.slug, size: new TextEncoder().encode(row.content_html).byteLength, exists: false })),
        images: [],
        total_size: totalSize,
        note: 'Backup D1-only: imagens hospedadas externamente e arquivos estáticos não são incluídos nem restaurados.',
      });
      const tableResults: Record<string, { total: number; applied: number; skipped: number; policy: string }> = {};
      const order = ['products','affiliate_products','subscribers','app_settings','redirects','clicks','blog_posts','landing_pages','email_sequence_sends'] as TableName[];
      for (const table of order) {
        const spec = TABLES[table] as { columns: readonly string[]; key: readonly string[] };
        const rows = checked.rows[table];
        let applied = 0;
        const columns = spec.columns.filter(column => !(table === 'email_sequence_sends' && column === 'id'));
        for (let offset = 0; offset < rows.length; offset += 50) {
          const statements = rows.slice(offset, offset + 50).map(row => {
            const placeholders = columns.map(() => '?').join(',');
            const updates = columns.filter(column => !spec.key.includes(column)).map(column => `${column}=excluded.${column}`).join(',');
            const conflictClause = conflict === 'skip' ? 'ON CONFLICT DO NOTHING' :
              `ON CONFLICT(${spec.key.join(',')}) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`;
            return db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ${conflictClause}`)
              .bind(...columns.map(column => row[column] ?? null));
          });
          if (statements.length) {
            const results = await db.batch(statements);
            applied += results.reduce((sum: number, result: any) => sum + Number(result?.meta?.changes || 0), 0);
          }
        }
        tableResults[table] = { total: rows.length, applied, skipped: conflict === 'skip' ? Math.max(0, rows.length - applied) : 0, policy: conflict };
      }
      return json({
        manifest: { version: 4, exportedAt: manifest.exportedAt || null, applied: true },
        tables: tableResults, posts: [], images: [], total_size: totalSize, applied: true,
        note: 'Restauração D1 concluída. Arquivos de mídia não fazem parte deste backup.',
      });
    }
    if (!media) return json({ error: 'Este backup v3 exige R2 para restaurar os arquivos de mídia. Use um backup D1-only v4.' }, 503);

    if (!Array.isArray(manifest.media) || manifest.media.length > MAX_MEDIA_OBJECTS) {
      return json({ error: 'A lista de arquivos R2 é inválida ou excede 1.000 objetos.' }, 413);
    }
    const archiveFiles = Object.values(zip.files).filter((entry: any) => !entry.dir);
    if (archiveFiles.some((entry: any) => entry.name !== 'manifest.json' && !entry.name.startsWith('media/'))) {
      return json({ error: 'O ZIP contém arquivos fora das pastas permitidas.' }, 400);
    }
    const entries = archiveFiles.filter((entry: any) => entry.name.startsWith('media/')) as any[];
    if (entries.length !== manifest.media.length) return json({ error: 'A quantidade de arquivos R2 não corresponde ao manifesto.' }, 400);

    const mediaItems: Array<{ key: string; size: number; mime: string; cacheControl: string; bytes: Uint8Array }> = [];
    const listed = new Set<string>();
    let totalMediaBytes = 0;
    for (const item of manifest.media) {
      if (!isRecord(item) || typeof item.key !== 'string' || !safeMediaKey(item.key) ||
          !Number.isInteger(item.size) || item.size <= 0 || item.size > 8 * 1024 * 1024 ||
          typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) ||
          typeof item.etag !== 'string' || item.etag.length > 200 ||
          typeof item.cacheControl !== 'string' || !/^public, max-age=\d{1,10}, immutable$/.test(item.cacheControl) ||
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
      if (bytes.byteLength !== item.size || await sha256(bytes) !== item.sha256 || !validImage(bytes, item.contentType)) {
        return json({ error: `O arquivo ${item.key} não passou na validação de imagem.` }, 415);
      }
      mediaItems.push({ key: item.key, size: item.size, mime: item.contentType, cacheControl: item.cacheControl, bytes });
    }
    if (entries.some(entry => !listed.has(entry.name.slice('media/'.length)))) {
      return json({ error: 'O ZIP contém mídia que não está declarada no manifesto.' }, 400);
    }

    // IDs de inscritos são referenciados pelo histórico de e-mails. Não mesclamos
    // automaticamente identidades divergentes (mesmo e-mail com outro ID).
    for (const subscriber of checked.rows.subscribers) {
      const existing = await db.prepare('SELECT id, email FROM subscribers WHERE id = ? OR email = ? COLLATE NOCASE LIMIT 1')
        .bind(subscriber.id, subscriber.email).first();
      if (existing && (Number(existing.id) !== Number(subscriber.id) || String(existing.email).toLowerCase() !== String(subscriber.email).toLowerCase())) {
        return json({ error: 'O backup contém um inscrito cujo ID/e-mail conflita com um registro diferente no destino. Para preservar o histórico de e-mails, restaure em um D1 vazio ou reconcilie os inscritos antes.' }, 409);
      }
    }

    const tablePreviews: Record<string, { total: number; existing: number }> = {};
    for (const table of Object.keys(TABLES) as TableName[]) {
      const count = await db.prepare(`SELECT COUNT(*) AS total FROM ${table}`).first();
      tablePreviews[table] = { total: checked.rows[table].length, existing: Number((count as any)?.total || 0) };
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
        httpMetadata: { contentType: item.mime, cacheControl: item.cacheControl },
      });
      imagesResult.push({ name: item.key, size: item.size, exists, status: exists ? 'overwritten' : 'created' });
    }

    const tableResults: Record<string, { total: number; applied: number; skipped: number; policy: string }> = {};
    const order = ['products','affiliate_products','subscribers','app_settings','redirects','clicks','blog_posts','landing_pages','email_sequence_sends'] as TableName[];
    for (const table of order) {
      const spec = TABLES[table] as { columns: readonly string[]; key: readonly string[] };
      const rows = checked.rows[table];
      let applied = 0;
      // IDs de eventos de analytics/envios são locais ao banco; as chaves de negócio
      // preservam a identidade e evitam colisões de autoincremento entre ambientes.
      // Preservar o ID dos cliques torna a restauração repetível: sem isso,
      // cada nova tentativa criaria cópias dos mesmos eventos de analytics.
      // O histórico de envios mantém IDs locais e usa sua chave de negócio única.
      const columns = spec.columns.filter(column =>
        !(table === 'email_sequence_sends' && column === 'id')
      );
      for (let offset = 0; offset < rows.length; offset += 50) {
        const statements = rows.slice(offset, offset + 50).map(row => {
          const placeholders = columns.map(() => '?').join(',');
          const updates = columns.filter(column => !spec.key.includes(column))
            .map(column => `${column}=excluded.${column}`).join(',');
          const keyClause = spec.key.join(',');
          const conflictClause = conflict === 'skip'
            ? 'ON CONFLICT DO NOTHING'
            : `ON CONFLICT(${keyClause}) DO ${updates ? `UPDATE SET ${updates}` : 'NOTHING'}`;
          const sql = `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders}) ${conflictClause}`;
          return db.prepare(sql).bind(...columns.map(column => row[column] ?? null));
        });
        if (statements.length) {
          const results = await db.batch(statements);
          applied += results.reduce((sum: number, result: any) => sum + Number(result?.meta?.changes || 0), 0);
        }
      }
      tableResults[table] = {
        total: rows.length,
        applied,
        skipped: conflict === 'skip' ? Math.max(0, rows.length - applied) : 0,
        policy: conflict,
      };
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
