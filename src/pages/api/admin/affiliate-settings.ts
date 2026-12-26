import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import legacyConfig from '../../../data/pluginsConfig.json';
import { validateSession } from '../../../lib/auth';

export const prerender = false;

async function readJsonLimited(request: Request, maxBytes: number): Promise<any | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) return null;
  if (!request.body) return null;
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
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SESSION_SECRET);
}
const fallback = () => {
  const a = (legacyConfig as any)?.affiliates ?? {};
  return {
    enabled: a.enabled !== false,
    amazonTag: typeof a.amazonTag === 'string' ? a.amazonTag : '',
    defaultButtonText: typeof a.defaultButtonText === 'string' ? a.defaultButtonText : 'Ver na Amazon',
    buttonColor: typeof a.buttonColor === 'string' ? a.buttonColor : '#FF9900',
    showPrices: a.showPrices !== false, showRatings: a.showRatings !== false,
    showProscons: a.showProscons !== false, showBadges: a.showBadges !== false,
    disclaimer: typeof a.disclaimer === 'string' ? a.disclaimer : '',
    showDisclaimer: a.showDisclaimer !== false,
  };
};
function valid(v: any) {
  return v && typeof v === 'object' && !Array.isArray(v) &&
    typeof v.enabled === 'boolean' && typeof v.amazonTag === 'string' && v.amazonTag.length <= 100 &&
    typeof v.defaultButtonText === 'string' && v.defaultButtonText.length <= 100 &&
    typeof v.buttonColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.buttonColor) &&
    ['showPrices','showRatings','showProscons','showBadges','showDisclaimer'].every(k => typeof v[k] === 'boolean') &&
    typeof v.disclaimer === 'string' && v.disclaimer.length <= 2000 &&
    !('amazonAccessKey' in v) && !('amazonSecretKey' in v) && !('accessKey' in v) && !('secretKey' in v);
}
export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const row = await env.DB.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind('affiliates').first();
    const saved = row?.setting_json ? JSON.parse(row.setting_json) : {};
    const defaults = fallback();
    // Lista permitida explícita: nunca devolve propriedades extras de configurações legadas.
    const publicSettings = {
      enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : defaults.enabled,
      amazonTag: typeof saved?.amazonTag === 'string' ? saved.amazonTag : defaults.amazonTag,
      defaultButtonText: typeof saved?.defaultButtonText === 'string' ? saved.defaultButtonText : defaults.defaultButtonText,
      buttonColor: typeof saved?.buttonColor === 'string' ? saved.buttonColor : defaults.buttonColor,
      showPrices: typeof saved?.showPrices === 'boolean' ? saved.showPrices : defaults.showPrices,
      showRatings: typeof saved?.showRatings === 'boolean' ? saved.showRatings : defaults.showRatings,
      showProscons: typeof saved?.showProscons === 'boolean' ? saved.showProscons : defaults.showProscons,
      showBadges: typeof saved?.showBadges === 'boolean' ? saved.showBadges : defaults.showBadges,
      disclaimer: typeof saved?.disclaimer === 'string' ? saved.disclaimer : defaults.disclaimer,
      showDisclaimer: typeof saved?.showDisclaimer === 'boolean' ? saved.showDisclaimer : defaults.showDisclaimer,
    };
    return json(publicSettings);
  } catch { return json({ error: 'Não foi possível carregar as configurações afiliadas.' }, 500); }
};
export const PUT: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await readJsonLimited(request, 16 * 1024) as any;
    if (!body) return json({ error: 'Corpo JSON inválido ou maior que 16 KB.' }, 413);
    if (!valid(body?.settings)) return json({ error: 'Configurações inválidas. Credenciais privadas não são aceitas nesta rota.' }, 400);
    await env.DB.prepare("INSERT INTO app_settings(setting_key,setting_json,updated_at) VALUES('affiliates',?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json,updated_at=excluded.updated_at")
      .bind(JSON.stringify(body.settings)).run();
    return json({ success: true });
  } catch { return json({ error: 'Não foi possível salvar as configurações afiliadas.' }, 500); }
};
