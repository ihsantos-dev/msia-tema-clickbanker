import type { APIRoute } from 'astro';
import pluginsConfig from '../../data/pluginsConfig.json';
import { readRuntimeSetting } from '../../lib/runtimeSettings';
import { addContact } from '../../plugins/email-list/brevo-api';

export const prerender = false;

const MAX_BODY_BYTES = 16_384;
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
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}


type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<{ meta?: { changes?: number } }>;
    };
  };
};

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function syncBrevoContact(env: any, locals: App.Locals, email: string, name: string): Promise<boolean | null> {
  const brevoKey = env.BREVO_API_KEY;
  if (typeof brevoKey !== 'string' || !brevoKey.trim()) return null;
  const emailListSettings = await readRuntimeSetting<any>(locals, 'emailList', (pluginsConfig as any)?.emailList || {});
  const listId = Number(env.BREVO_LIST_ID || emailListSettings?.brevoListId);
  if (!Number.isInteger(listId) || listId <= 0) return null;
  try {
    const result = await addContact(brevoKey, email, listId, name || undefined);
    return result.success;
  } catch {
    return false;
  }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

  const db = ((locals as any).cloudflareEnv ?? {}).DB as D1 | undefined;
  if (!db) return json({ error: 'Serviço de inscrição temporariamente indisponível.' }, 503);

  try {
    const body = await readJsonBody(request);
    if (!body || typeof body !== 'object') return json({ error: 'Body inválido.' }, 400);

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const source = typeof body.source === 'string' && /^[a-z0-9_-]{1,40}$/i.test(body.source)
      ? body.source : 'widget';

    if (!email) return json({ error: 'Email é obrigatório.' }, 400);
    if (email.length > 254 || !validEmail(email)) return json({ error: 'Email inválido.' }, 400);

    const env = ((locals as any).cloudflareEnv ?? {});
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const ipHash = await sha256(ip);
    const now = Math.floor(Date.now() / 1000);
    // Remove hashed-IP counters older than 24 hours; the migration indexes this timestamp.
    await db.prepare('DELETE FROM subscribe_rate_limits WHERE window_started_at < ?').bind(now - 86400).run();
    await db.prepare(
      "INSERT INTO subscribe_rate_limits (ip_hash, window_started_at, request_count) VALUES (?, ?, 1) ON CONFLICT(ip_hash) DO UPDATE SET window_started_at = CASE WHEN excluded.window_started_at - subscribe_rate_limits.window_started_at >= 3600 THEN excluded.window_started_at ELSE subscribe_rate_limits.window_started_at END, request_count = CASE WHEN excluded.window_started_at - subscribe_rate_limits.window_started_at >= 3600 THEN 1 ELSE subscribe_rate_limits.request_count + 1 END"
    ).bind(ipHash, now).run();

    const limit = await db.prepare(
      'SELECT request_count FROM subscribe_rate_limits WHERE ip_hash = ?'
    ).bind(ipHash).first<{ request_count: number }>();
    if ((limit?.request_count ?? 0) > 10) {
      return json({ error: 'Muitas tentativas. Tente novamente mais tarde.' }, 429);
    }

    const inserted = await db.prepare(
      "INSERT INTO subscribers (email, name, source, tags_json, status) VALUES (?, ?, ?, '[]', 'active') ON CONFLICT(email) DO NOTHING"
    ).bind(email, name, source).run();

    if (!inserted.meta?.changes) {
      const existing = await db.prepare(
        'SELECT status, name FROM subscribers WHERE email = ?'
      ).bind(email).first<{ status: string; name: string }>();
      if (existing?.status === 'unsubscribed') {
        return json({
          success: false,
          message: 'Este endereço cancelou a inscrição anteriormente e não foi reativado automaticamente.',
        }, 409);
      }
      if (!existing) return json({ error: 'Não foi possível confirmar a inscrição.' }, 500);

      // Repetir o cadastro também tenta recuperar uma sincronização anterior que falhou.
      const brevoSync = await syncBrevoContact(env, locals, email, name || existing.name || '');
      return json({
        success: true,
        message: brevoSync === false
          ? 'Você já está inscrito. A sincronização com a lista de e-mail ainda não foi concluída; tente novamente mais tarde.'
          : 'Você já está inscrito!',
      });
    }

    const brevoSync = await syncBrevoContact(env, locals, email, name);
    return json({
      success: true,
      message: brevoSync === false
        ? 'Inscrição recebida. A sincronização com a lista de e-mail ainda não foi concluída; tente novamente mais tarde.'
        : 'Inscrito com sucesso!',
    });
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'Requisição muito grande.' }, 413);
    return json({ error: 'Não foi possível concluir a inscrição.' }, 500);
  }
};
