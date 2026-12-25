import type { APIRoute } from 'astro';
import authors from '../../../data/authors.json';
import categories from '../../../data/categories.json';
import siteConfig from '../../../data/siteConfig.json';
import menu from '../../../data/menu.json';
import home from '../../../data/home.json';
import promoBar from '../../../data/promoBar.json';
import privacy from '../../../data/privacy.json';
import terms from '../../../data/terms.json';
import sobre from '../../../data/sobre.json';
import contato from '../../../data/contato.json';
import pluginsConfig from '../../../data/pluginsConfig.json';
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
async function readSetting(db: any, key: string, fallback: unknown) {
  const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind(key).first();
  if (row?.setting_json) return JSON.parse(row.setting_json);
  await db.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES(?,?) ON CONFLICT(setting_key) DO NOTHING")
    .bind(key, JSON.stringify(fallback)).run();
  return fallback;
}
function validCategories(value: any) {
  return Array.isArray(value) && value.length <= 300 && value.every(item =>
    item && typeof item === 'object' && typeof item.name === 'string' && item.name.trim().length > 0 &&
    item.name.length <= 120 && typeof item.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug) &&
    (item.description === undefined || (typeof item.description === 'string' && item.description.length <= 1000))
  );
}
function validLegal(value: any) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.title === 'string' && value.title.length <= 180 &&
    typeof value.lastUpdated === 'string' && value.lastUpdated.length <= 80 &&
    Array.isArray(value.content) && value.content.length <= 100 && value.content.every((section: any) =>
      section && typeof section.title === 'string' && section.title.length <= 180 &&
      typeof section.text === 'string' && section.text.length <= 12000
    );
}

function validMenu(value: any) {
  return value && typeof value === 'object' && Array.isArray(value.items) && value.items.length <= 40 &&
    value.items.every((item: any) => {
      if (!item || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 80 ||
          typeof item.href !== 'string' || !item.href.trim() || item.href.length > 500) return false;
      const href = item.href.trim();
      if (href.startsWith('/') && !href.startsWith('//') && !href.includes('\\\\')) return true;
      try {
        const parsed = new URL(href);
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
      } catch { return false; }
    });
}
function validSiteConfig(value: any) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.name !== undefined && (typeof value.name !== 'string' || value.name.length > 120)) return false;
  if (value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 500)) return false;
  if (value.url !== undefined) {
    try { const u = new URL(value.url); if (u.protocol !== 'https:' || u.username || u.password) return false; }
    catch { return false; }
  }
  if (value.theme?.primary !== undefined && !/^#[0-9a-fA-F]{6}$/.test(value.theme.primary)) return false;
  return true;
}
function validPromoBar(value: any) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.enabled === 'boolean' && typeof value.emoji === 'string' && value.emoji.length <= 16 &&
    typeof value.text === 'string' && value.text.length <= 300 &&
    typeof value.ctaText === 'string' && value.ctaText.length <= 100 &&
    typeof value.productSlug === 'string' && value.productSlug.length <= 120 &&
    (value.productSlug === '' || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.productSlug)) &&
    typeof value.dismissible === 'boolean' && ['primary', 'ink'].includes(value.background);
}
function validEmailList(value: any) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (value.brevoListId !== undefined && (typeof value.brevoListId !== 'string' || value.brevoListId.length > 80)) return false;
  const validText = (v: any, max: number) => v === undefined || (typeof v === 'string' && v.length <= max);
  const popup = value.popup;
  const sidebar = value.sidebar;
  const inline = value.inline;
  if (!popup || typeof popup !== 'object' || Array.isArray(popup) ||
      ![true, false].includes(popup.enabled) ||
      !validText(popup.headline, 160) || !validText(popup.subheadline, 500) ||
      !['delay', 'scroll'].includes(popup.triggerType) ||
      !Number.isFinite(popup.triggerValue) || popup.triggerValue < 0 || popup.triggerValue > 3600 ||
      typeof popup.showOnce !== 'boolean') return false;
  if (!sidebar || typeof sidebar !== 'object' || Array.isArray(sidebar) ||
      typeof sidebar.enabled !== 'boolean' ||
      !validText(sidebar.headline, 160) || !validText(sidebar.subheadline, 500)) return false;
  if (!inline || typeof inline !== 'object' || Array.isArray(inline) ||
      typeof inline.enabled !== 'boolean' ||
      !validText(inline.headline, 160) || !validText(inline.subheadline, 500) ||
      !Number.isInteger(inline.position) || inline.position < 1 || inline.position > 30) return false;
  return true;
}
function validAuthors(value: any) {
  return Array.isArray(value) && value.length <= 300 && value.every(item =>
    item && typeof item === 'object' && typeof item.name === 'string' && item.name.trim().length > 0 &&
    item.name.length <= 160 && (item.id === undefined || (typeof item.id === 'string' && item.id.length <= 120)) &&
    (item.avatar === undefined || (typeof item.avatar === 'string' && item.avatar.length <= 2048)) &&
    (item.bio === undefined || (typeof item.bio === 'string' && item.bio.length <= 4000))
  );
}
export const GET: APIRoute = async ({ url, request, locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  const type = url.searchParams.get('type');
  if (!['authors', 'categories', 'siteConfig', 'menu', 'home', 'privacy', 'terms', 'sobre', 'contato', 'adsense', 'emailList', 'promoBar'].includes(type || '')) return json({ error: 'Tipo de conteúdo inválido.' }, 400);
  try {
    if (type === 'siteConfig') return env.DB ? json(await readSetting(env.DB, 'siteConfig', siteConfig)) : json(siteConfig);
    if (type === 'menu') return env.DB ? json(await readSetting(env.DB, 'menu', menu)) : json(menu);
    if (type === 'promoBar') return env.DB ? json(await readSetting(env.DB, 'promoBar', promoBar)) : json(promoBar);
    if (type === 'home') {
      if (!env.DB) return json(home);
      return json(await readSetting(env.DB, 'home', home));
    }
    if (type === 'emailList') {
      const legacy = (pluginsConfig as any)?.emailList || {};
      const fallback = { brevoListId: legacy.brevoListId || '', popup: legacy.popup || {}, sidebar: legacy.sidebar || {}, inline: legacy.inline || {} };
      if (!env.DB) return json(fallback);
      return json(await readSetting(env.DB, 'emailList', fallback));
    }
    if (type === 'adsense') {
      const fallback = (pluginsConfig as any)?.adsense || {};
      if (!env.DB) return json({ publisherId: fallback.publisherId || '' });
      return json(await readSetting(env.DB, 'adsense', { publisherId: fallback.publisherId || '' }));
    }
    if (type === 'sobre' || type === 'contato') {
      if (!env.DB) return json(type === 'sobre' ? sobre : contato);
      return json(await readSetting(env.DB, type, type === 'sobre' ? sobre : contato));
    }
    if (type === 'privacy' || type === 'terms') {
      if (!env.DB) return json(type === 'privacy' ? privacy : terms);
      return json(await readSetting(env.DB, type, type === 'privacy' ? privacy : terms));
    }
    if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
    const key = type as 'authors' | 'categories';
    const data = await readSetting(env.DB, key, key === 'authors' ? authors : categories);
    return json(data);
  } catch {
    return json({ error: 'Não foi possível carregar os dados auxiliares do editor.' }, 500);
  }
};
export const PUT: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await request.json().catch(() => null) as any;
    const type = body?.type;
    const data = body?.data;
    if (type === 'categories' ? !validCategories(data) : type === 'authors' ? !validAuthors(data) : type === 'home' ? (!data || typeof data !== 'object' || Array.isArray(data)) : type === 'siteConfig' ? !validSiteConfig(data) : type === 'menu' ? !validMenu(data) : type === 'privacy' || type === 'terms' ? !validLegal(data) : type === 'sobre' || type === 'contato' ? (!data || typeof data !== 'object' || Array.isArray(data)) : type === 'adsense' ? (!data || typeof data !== 'object' || Array.isArray(data) || (data.publisherId !== undefined && (typeof data.publisherId !== 'string' || data.publisherId.length > 80 || (data.publisherId !== '' && !/^ca-pub-[0-9]{8,30}$/.test(data.publisherId))))) : type === 'emailList' ? !validEmailList(data) : type === 'promoBar' ? !validPromoBar(data) : true) {
      return json({ error: 'Dados inválidos para salvar.' }, 400);
    }
    const serialized = JSON.stringify(data);
    if (serialized.length > 350000) return json({ error: 'Dados excedem o limite permitido.' }, 413);
    await env.DB.prepare(
      "INSERT INTO app_settings(setting_key,setting_json,updated_at) VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json,updated_at=excluded.updated_at"
    ).bind(type, serialized).run();
    return json({ success: true });
  } catch {
    return json({ error: 'Não foi possível salvar os dados auxiliares.' }, 500);
  }
};
