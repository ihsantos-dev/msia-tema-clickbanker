import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';


async function readJsonLimited(request: Request): Promise<any | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > 4096) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 4096) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}

export const prerender = false;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SESSION_SECRET);
}
const KEY = 'search_console_settings';

export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const row = await env.DB.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind(KEY).first();
    const settings = row?.setting_json ? JSON.parse(row.setting_json) : {};
    return json({
      verificationTag: typeof settings.verificationTag === 'string' ? settings.verificationTag : '',
      siteUrl: typeof settings.siteUrl === 'string' ? settings.siteUrl : '',
      serviceAccountConfigured: typeof env.GSC_SERVICE_ACCOUNT_JSON === 'string' && env.GSC_SERVICE_ACCOUNT_JSON.trim().length > 0,
    });
  } catch {
    return json({ error: 'Não foi possível carregar as configurações do Search Console.' }, 500);
  }
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await readJsonLimited(request) as any;
    if (!body) return json({ error: 'Corpo JSON inválido ou maior que 4 KB.' }, 413);
    const verificationTag = typeof body?.verificationTag === 'string' ? body.verificationTag.trim() : '';
    const siteUrl = typeof body?.siteUrl === 'string' ? body.siteUrl.trim() : '';
    if (verificationTag.length > 500 || siteUrl.length > 500) return json({ error: 'Configuração excede o limite permitido.' }, 400);
    if (siteUrl) {
      let parsed: URL;
      try { parsed = new URL(siteUrl); } catch { return json({ error: 'URL do site inválida.' }, 400); }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return json({ error: 'Informe uma URL HTTPS válida do Search Console.' }, 400);
    }
    const settings = { verificationTag, siteUrl };
    await env.DB.prepare(
      "INSERT INTO app_settings (setting_key,setting_json,updated_at) VALUES (?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json,updated_at=excluded.updated_at"
    ).bind(KEY, JSON.stringify(settings)).run();
    return json({ success: true, serviceAccountConfigured: typeof env.GSC_SERVICE_ACCOUNT_JSON === 'string' && env.GSC_SERVICE_ACCOUNT_JSON.trim().length > 0 });
  } catch {
    return json({ error: 'Não foi possível salvar as configurações do Search Console.' }, 500);
  }
};