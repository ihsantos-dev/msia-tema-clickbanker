import type { APIRoute } from 'astro';
import legacyLandings from '../../../data/landingPages.json';
import seedProducts from '../../../data/products.json';
import { validateSession } from '../../../lib/auth';

export const prerender = false;
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SECRET);
}
function validLanding(v: any): boolean {
  return !!v && typeof v === 'object' && !Array.isArray(v) &&
    typeof v.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.slug) &&
    typeof v.productSlug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.productSlug) &&
    typeof v.published === 'boolean' && Array.isArray(v.blocks) && v.blocks.length <= 60 &&
    !!v.seo && typeof v.seo === 'object' &&
    (v.seo.title === undefined || (typeof v.seo.title === 'string' && v.seo.title.length <= 180)) &&
    (v.seo.description === undefined || (typeof v.seo.description === 'string' && v.seo.description.length <= 1000));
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
        ).bind(lp.slug, slugs.has(lp.productSlug) ? lp.productSlug : null, JSON.stringify(lp), lp.published === false ? 0 : 1)),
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
    const body = await request.json().catch(() => null) as any;
    const list = body?.landings;
    if (!Array.isArray(list) || list.length > 100 || !list.every(validLanding) ||
        new Set(list.map((lp: any) => lp.slug)).size !== list.length ||
        JSON.stringify(list).length > 5_000_000) return json({ error: 'Lista de landing pages inválida.' }, 400);
    const available = await env.DB.prepare('SELECT slug FROM products WHERE active=1').all();
    const productSlugs = new Set((available.results ?? []).map((p: any) => p.slug));
    if (list.some((lp: any) => !productSlugs.has(lp.productSlug))) {
      return json({ error: 'Uma ou mais landing pages apontam para produtos inexistentes ou inativos.' }, 400);
    }
    await env.DB.batch([
      env.DB.prepare('DELETE FROM landing_pages'),
      env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('landing_pages_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ...list.map((lp: any) => env.DB.prepare(
        "INSERT INTO landing_pages(slug,product_slug,data_json,published,updated_at) VALUES(?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))"
      ).bind(lp.slug, lp.productSlug, JSON.stringify(lp), lp.published ? 1 : 0)),
    ]);
    return json({ success: true, count: list.length });
  } catch { return json({ error: 'Não foi possível salvar as landing pages.' }, 500); }
};
