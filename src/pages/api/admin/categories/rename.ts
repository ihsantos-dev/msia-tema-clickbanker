import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import legacyCategories from '../../../../data/categories.json';
import { normalizeCategories, slugifyCategory } from '../../../../lib/categorySlug';

export const prerender = false;
async function readBoundedText(request: Request, maxBytes: number): Promise<string | null> {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
export const POST: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  const db = env.DB;
  if (!db) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const raw = await readBoundedText(request, 16_384);
    if (raw === null) return json({ error: 'Requisição muito grande.' }, 413);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return json({ error: 'JSON inválido.' }, 400); }
    const body = parsed as any;
    const oldName = typeof body?.oldName === 'string' ? body.oldName.trim() : '';
    const newName = typeof body?.newName === 'string' ? body.newName.trim() : '';
    const newSlug = typeof body?.newSlug === 'string' ? body.newSlug.trim() : slugifyCategory(newName);
    const description = typeof body?.description === 'string' ? body.description.trim() : '';
    if (!oldName || !newName || oldName.length > 120 || newName.length > 120) return json({ error: 'Nome de categoria inválido.' }, 400);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(newSlug) || newSlug.length > 140) return json({ error: 'Slug de categoria inválido.' }, 400);
    if (description.length > 1000) return json({ error: 'Descrição muito longa.' }, 400);

    const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind('categories').first();
    const current = normalizeCategories(row?.setting_json ? JSON.parse(row.setting_json) : legacyCategories);
    const index = current.findIndex((item: any) => item.name === oldName);
    if (index < 0) return json({ error: 'Categoria não encontrada.' }, 404);
    const old = current[index];
    if (current.some((item: any, i: number) => i !== index && (item.name === newName || item.slug === newSlug))) {
      return json({ error: 'Já existe uma categoria com esse nome ou URL.' }, 409);
    }
    const updated = [...current];
    updated[index] = description ? { name: newName, slug: newSlug, description } : { name: newName, slug: newSlug };
    const statements = [
      db.prepare('UPDATE blog_posts SET category=? WHERE category=?').bind(newName, oldName),
      db.prepare("INSERT INTO app_settings(setting_key,setting_json,updated_at) VALUES('categories',?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json,updated_at=excluded.updated_at").bind(JSON.stringify(updated)),
    ];
    const redirectsCreated = body?.createRedirect === true && old.slug !== newSlug;
    if (redirectsCreated) {
      statements.push(db.prepare("INSERT INTO redirects(from_path,to_url,status_code,enabled,updated_at) VALUES(?,?,301,1,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(from_path) DO UPDATE SET to_url=excluded.to_url,status_code=301,enabled=1,updated_at=excluded.updated_at").bind(`/categoria/${old.slug}`, `/categoria/${newSlug}`));
    }
    const results = await db.batch(statements);
    const postsUpdated = Number(results?.[0]?.meta?.changes || 0);
    return json({ success: true, postsUpdated, redirectsCreated: redirectsCreated ? 1 : 0 });
  } catch {
    return json({ error: 'Não foi possível renomear a categoria no D1.' }, 500);
  }
};
