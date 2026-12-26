import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import legacyProducts from '../../../data/affiliateProducts.json';
import { validateSession } from '../../../lib/auth';
import { isSafeImageSource } from '../../../lib/safeImageSource';

export const prerender = false;
const MAX_BODY_BYTES = 5_000_000;
async function readJsonBody(request: Request): Promise<any | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new RangeError('payload-too-large');
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError('payload-too-large');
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
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return null; }
}
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SESSION_SECRET);
}
type Product = { slug: string; enabled?: boolean; [key: string]: unknown };
function validProduct(value: any): value is Product {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug)) return false;
  for (const key of ['title', 'description', 'buttonText', 'badge', 'price', 'originalPrice']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 5000)) return false;
  }
  for (const key of ['amazonUrl']) {
    if (value[key]) {
      try { const u = new URL(value[key]); if (u.protocol !== 'https:' || u.username || u.password) return false; }
      catch { return false; }
    }
  }
  if (value.image !== undefined && !isSafeImageSource(value.image)) return false;
  if (value.extraLinks !== undefined && (!Array.isArray(value.extraLinks) || value.extraLinks.length > 20 ||
      !value.extraLinks.every((x: any) => x && typeof x.label === 'string' && x.label.length <= 100 &&
        typeof x.url === 'string' && (() => {
          try { const u = new URL(x.url); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password; }
          catch { return false; }
        })()))) return false;
  return true;
}
export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    let rows = await env.DB.prepare('SELECT data_json FROM affiliate_products ORDER BY updated_at DESC').all();
    const marker = await env.DB.prepare("SELECT setting_json FROM app_settings WHERE setting_key='affiliate_products_imported'").first();
    if (!marker) {
      const seeds = Array.isArray(legacyProducts) ? (legacyProducts as Product[]).filter(validProduct) : [];
      await env.DB.batch([
        ...seeds.map(p => env.DB.prepare('INSERT OR IGNORE INTO affiliate_products(slug,data_json,enabled) VALUES(?,?,?)')
          .bind(p.slug, JSON.stringify(p), p.enabled === false ? 0 : 1)),
        env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('affiliate_products_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ]);
      rows = await env.DB.prepare('SELECT data_json FROM affiliate_products ORDER BY updated_at DESC').all();
    }
    const products = (rows.results ?? []).flatMap((r: any) => {
      try { const p = JSON.parse(r.data_json); return validProduct(p) ? [p] : []; } catch { return []; }
    });
    return json({ products });
  } catch { return json({ error: 'Não foi possível carregar os produtos afiliados.' }, 500); }
};
export const PUT: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await readJsonBody(request);
    if (!Array.isArray(body?.products) || body.products.length > 1000 ||
        !body.products.every(validProduct) ||
        new Set(body.products.map((p: Product) => p.slug)).size !== body.products.length) {
      return json({ error: 'Lista de produtos inválida.' }, 400);
    }
    if (body.products.length === 0) {
      const existing = await env.DB.prepare('SELECT slug FROM affiliate_products LIMIT 1').all();
      if ((existing.results ?? []).length > 0) {
        return json({ error: 'A lista vazia não pode desativar todos os produtos afiliados. Preserve os produtos ou faça a remoção individual pelo painel.' }, 409);
      }
    }
    await env.DB.batch([
      env.DB.prepare('UPDATE affiliate_products SET enabled=0'),
      env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('affiliate_products_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ...body.products.map((p: Product) => env.DB.prepare(
        "INSERT INTO affiliate_products(slug,data_json,enabled,updated_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(slug) DO UPDATE SET data_json=excluded.data_json,enabled=excluded.enabled,updated_at=excluded.updated_at"
      ).bind(p.slug, JSON.stringify(p), p.enabled === false ? 0 : 1)),
    ]);
    return json({ success: true, count: body.products.length });
  } catch (error) { if (error instanceof RangeError) return json({ error: 'A lista de produtos afiliados excede 5 MB.' }, 413); return json({ error: 'Não foi possível salvar os produtos afiliados.' }, 500); }
};
