import type { APIRoute } from 'astro';
import legacyLandings from '../../../data/landingPages.json';
import seedProducts from '../../../data/products.json';
import { validateSession } from '../../../lib/auth';

export const prerender = false;
const MAX_BODY_BYTES = 5_000_000;
const BLOCK_TYPES = new Set([
  'hero', 'problem', 'solution', 'benefits', 'testimonials', 'faq',
  'cta-final', 'text-image', 'gallery', 'stats', 'quote', 'countdown',
]);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SESSION_SECRET);
}
function safeImage(value: unknown): boolean {
  if (value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.length > 2048 || /[\\u0000-\\u0020\\\\]/.test(value)) return false;
  if (value.startsWith('/')) {
    return !value.startsWith('//') && !value.startsWith('/media/') &&
      !value.split(/[?#]/, 1)[0].split('/').some(part => part === '..');
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}
function safeLink(value: unknown): boolean {
  if (value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.length > 2048) return false;
  if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return true;
  try { const u = new URL(value); return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password; }
  catch { return false; }
}
function validValue(value: any, depth = 0): boolean {
  if (value === undefined) return true;
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return true;
  if (typeof value === 'string') return value.length <= 10_000;
  if (Array.isArray(value)) return value.length <= 100 && value.every(v => validValue(v, depth + 1));
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  if (entries.length > 100) return false;
  return entries.every(([key, item]) =>
    key.length <= 80 && !['__proto__', 'prototype', 'constructor'].includes(key) &&
    validValue(item, depth + 1) &&
    (!['image', 'avatar', 'thumbnail', 'src'].includes(key) || safeImage(item)) &&
    (key !== 'ctaLink' || safeLink(item))
  );
}
function validLanding(v: any): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      typeof v.slug !== 'string' || v.slug.length > 180 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.slug) ||
      typeof v.productSlug !== 'string' || v.productSlug.length > 180 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.productSlug) ||
      typeof v.published !== 'boolean' || !Array.isArray(v.blocks) ||
      v.blocks.length < 1 || v.blocks.length > 60 ||
      !v.seo || typeof v.seo !== 'object' || Array.isArray(v.seo) ||
      (v.seo.title !== undefined && (typeof v.seo.title !== 'string' || v.seo.title.length > 180)) ||
      (v.seo.description !== undefined && (typeof v.seo.description !== 'string' || v.seo.description.length > 1000)) ||
      (v.primaryColor !== undefined && (typeof v.primaryColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.primaryColor))) ||
      (v.thumbnail !== undefined && !safeImage(v.thumbnail)) ||
      (v.fontFamily !== undefined && (typeof v.fontFamily !== 'string' || v.fontFamily.length > 60)) ||
      !validValue(v.widgets)) return false;

  const ids = new Set<string>();
  for (const block of v.blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block) ||
        typeof block.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(block.id) ||
        ids.has(block.id) || typeof block.type !== 'string' || !BLOCK_TYPES.has(block.type) ||
        !block.data || typeof block.data !== 'object' || Array.isArray(block.data) ||
        !validValue(block.data) || !validValue(block.style)) return false;
    ids.add(block.id);
    if (block.style?.background !== undefined &&
        !['default', 'muted', 'dark', 'primary'].includes(block.style.background) &&
        !(typeof block.style.background === 'string' && /^#[0-9a-f]{6}$/i.test(block.style.background))) return false;
    if (block.style?.textColor !== undefined &&
        !(typeof block.style.textColor === 'string' && /^#[0-9a-f]{6}$/i.test(block.style.textColor))) return false;
  }
  if (v.widgets?.promoBar && !safeLink(v.widgets.promoBar.ctaLink)) return false;
  return true;
}
async function readBody(request: Request): Promise<any | null> {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) throw new RangeError('payload-too-large');
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new RangeError('payload-too-large'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

export const GET: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    let rows = await env.DB.prepare('SELECT data_json FROM landing_pages ORDER BY updated_at DESC').all();
    const marker = await env.DB.prepare("SELECT setting_json FROM app_settings WHERE setting_key='landing_pages_imported'").first();
    if (!marker) {
      const products = await env.DB.prepare('SELECT slug FROM products').all();
      if (!products.results?.length && Array.isArray(seedProducts) && seedProducts.length) {
        await env.DB.batch((seedProducts as any[]).filter(p => p && typeof p.slug === 'string').map(p =>
          env.DB.prepare('INSERT OR IGNORE INTO products(slug,data_json,active) VALUES(?,?,?)')
            .bind(p.slug, JSON.stringify(p), p.active === false ? 0 : 1)));
      }
      const available = await env.DB.prepare('SELECT slug FROM products').all();
      const slugs = new Set((available.results ?? []).map((p: any) => p.slug));
      const legacy = Array.isArray(legacyLandings) ? legacyLandings.filter(validLanding) : [];
      await env.DB.batch([
        ...legacy.map((lp: any) => env.DB.prepare(
          'INSERT OR IGNORE INTO landing_pages(slug,product_slug,data_json,published) VALUES(?,?,?,?)'
        ).bind(lp.slug, slugs.has(lp.productSlug) ? lp.productSlug : null, JSON.stringify(lp), lp.published ? 1 : 0)),
        env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('landing_pages_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ]);
      rows = await env.DB.prepare('SELECT data_json FROM landing_pages ORDER BY updated_at DESC').all();
    }
    const landings = (rows.results ?? []).flatMap((row: any) => {
      try { const item = JSON.parse(row.data_json); return validLanding(item) ? [item] : []; } catch { return []; }
    });
    return json({ landings });
  } catch { return json({ error: 'Não foi possível carregar as landing pages.' }, 500); }
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await readBody(request);
    const list = body?.landings;
    if (!Array.isArray(list) || list.length > 100 || !list.every(validLanding) ||
        new Set(list.map((lp: any) => lp.slug)).size !== list.length) {
      return json({ error: 'Lista de landing pages inválida.' }, 400);
    }
    if (list.length === 0) {
      const existing = await env.DB.prepare('SELECT slug FROM landing_pages LIMIT 1').all();
      if ((existing.results ?? []).length > 0) {
        return json({ error: 'A lista vazia não pode apagar todas as landing pages. Remova as páginas individualmente pelo painel.' }, 409);
      }
    }
    const available = await env.DB.prepare('SELECT slug FROM products WHERE active=1').all();
    const productSlugs = new Set((available.results ?? []).map((p: any) => p.slug));
    if (list.some((lp: any) => !productSlugs.has(lp.productSlug))) {
      return json({ error: 'Cada landing page precisa estar vinculada a um produto ativo.' }, 400);
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM landing_pages'),
      env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('landing_pages_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ...list.map((lp: any) => env.DB.prepare(
        "INSERT INTO landing_pages(slug,product_slug,data_json,published,updated_at) VALUES(?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
      ).bind(lp.slug, lp.productSlug, JSON.stringify(lp), lp.published ? 1 : 0)),
    ]);
    return json({ success: true, count: list.length });
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'A lista de landing pages excede o limite de 5 MB.' }, 413);
    return json({ error: 'Não foi possível salvar as landing pages.' }, 500);
  }
};
