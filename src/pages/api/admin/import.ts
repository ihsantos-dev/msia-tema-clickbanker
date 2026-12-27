import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

const MAX_REQUEST_BYTES = 26 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 25 * 1024 * 1024;
const MAX_DATABASE_BYTES = 20 * 1024 * 1024;
const MAX_ROWS_PER_TABLE = 10_000;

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
  const env = ((locals as any).cloudflareEnv ?? {});
  const db = env.DB;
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
    if (manifest?.version !== 4) return json({ error: 'Somente backups D1-only v4 são aceitos. Backups antigos v2/v3 que incluem mídia R2 precisam ser convertidos em ambiente compatível antes da restauração.' }, 410);

    if (manifest?.version !== 4 || !['0004_admin_login_rate_limit', '0005_ai_generation_rate_limit'].includes(manifest.schemaVersion)) return json({ error: 'Versão de backup ou esquema D1 não suportado.' }, 400);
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
  } catch {
    return json({ error: 'Não foi possível processar o backup completo. Verifique o arquivo; a importação pode ter sido parcialmente aplicada se a falha ocorreu durante a restauração.' }, 400);
  }
};
