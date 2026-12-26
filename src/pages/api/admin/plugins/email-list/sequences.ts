import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import legacyConfig from '../../../../../data/pluginsConfig.json';

export const prerender = false;

const MAX_BODY_BYTES = 1_100_000;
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


type Sequence = { id?: string; subject: string; body: string; delayDays: number };
type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

const SETTING_KEY = 'email_sequences';

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function validSequences(value: unknown): value is Sequence[] {
  return Array.isArray(value) && value.length <= 50 && value.every(item =>
    item && typeof item === 'object' &&
    (item.id === undefined || (typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(item.id))) &&
    typeof item.subject === 'string' && item.subject.length <= 200 &&
    typeof item.body === 'string' && item.body.length <= 20000 &&
    Number.isInteger(item.delayDays) && item.delayDays >= 0 && item.delayDays <= 3650
  );
}

async function getSequences(db: D1): Promise<Sequence[]> {
  const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key = ?')
    .bind(SETTING_KEY).first<{ setting_json: string }>();
  if (row?.setting_json) {
    const parsed = JSON.parse(row.setting_json);
    return validSequences(parsed) ? parsed.map((item, index) => ({ ...item, id: item.id || `legacy_${index}` })) : [];
  }

  // Importação inicial e idempotente do conteúdo legado já versionado.
  const legacy = (legacyConfig as any)?.emailList?.sequences ?? [];
  const initial = validSequences(legacy) ? legacy.map((item: Sequence, index: number) => ({ ...item, id: item.id || `legacy_${index}` })) : [];
  await db.prepare(
    "INSERT INTO app_settings (setting_key, setting_json) VALUES (?, ?) ON CONFLICT(setting_key) DO NOTHING"
  ).bind(SETTING_KEY, JSON.stringify(initial)).run();
  return initial;
}

async function authorized(request: Request, env: any) {
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  return validateSession(cookie, env.ADMIN_SESSION_SECRET);
}

export const GET: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return response({ success: false, message: 'Não autorizado.' }, 401);
  const db = env.DB as D1 | undefined;
  if (!db) return response({ success: false, message: 'Banco D1 indisponível.' }, 503);
  try {
    return response({ sequences: await getSequences(db) });
  } catch {
    return response({ success: false, message: 'Não foi possível carregar as sequências.' }, 500);
  }
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const env = cloudflareEnv;
  if (!await authorized(request, env)) return response({ success: false, message: 'Não autorizado.' }, 401);
  const db = env.DB as D1 | undefined;
  if (!db) return response({ success: false, message: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await readJsonBody(request);
    if (!body || !validSequences(body.sequences) || new Set(body.sequences.map((item: Sequence, index: number) => item.id || `legacy_${index}`)).size !== body.sequences.length) {
      return response({ success: false, message: 'Dados das sequências inválidos.' }, 400);
    }
    await db.prepare(
      "INSERT INTO app_settings (setting_key, setting_json, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json = excluded.setting_json, updated_at = excluded.updated_at"
    ).bind(SETTING_KEY, JSON.stringify(body.sequences)).run();
    return response({ success: true });
  } catch (error) {
    if (error instanceof RangeError) return response({ success: false, message: 'A configuração das sequências excede 1,1 MB.' }, 413);
    return response({ success: false, message: 'Não foi possível salvar as sequências.' }, 500);
  }
};
