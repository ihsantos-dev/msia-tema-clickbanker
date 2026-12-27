import type { APIRoute } from 'astro';
import { verifyUnsubscribeToken } from '../../lib/unsubscribe';

export const prerender = false;

type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

function page(title: string, message: string, token?: string, status = 200) {
  const safeToken = token && /^[0-9]{1,12}\\.[a-f0-9]{64}$/.test(token) ? token : '';
  const form = safeToken
    ? `<form method="post" action="/api/unsubscribe"><input type="hidden" name="token" value="${safeToken}"><button type="submit">Confirmar cancelamento</button></form>`
    : '';
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title}</title><body style="font-family:system-ui,sans-serif;max-width:560px;margin:12vh auto;padding:24px;line-height:1.6;color:#222"><h1>${title}</h1><p>${message}</p>${form}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

async function readToken(request: Request): Promise<string> {
  const type = request.headers.get('content-type') || '';
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) return '';
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > 512) return '';
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 512) {
        await reader.cancel();
        return '';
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
  const form = new URLSearchParams(new TextDecoder().decode(bytes));
  return form.get('token') || '';
}

export const GET: APIRoute = async ({ request, locals }) => {
  const env = ((locals as any).cloudflareEnv ?? {});
  const token = new URL(request.url).searchParams.get('token') || '';
  const id = await verifyUnsubscribeToken(token, env.ADMIN_SESSION_SECRET);
  if (!id) return page('Link inválido', 'Este link de cancelamento é inválido ou não está mais disponível.', undefined, 400);

  const db = env.DB as D1 | undefined;
  if (!db) return page('Indisponível', 'Não foi possível acessar o cadastro agora. Tente novamente mais tarde.', undefined, 503);
  const subscriber = await db.prepare('SELECT status FROM subscribers WHERE id = ?').bind(id).first<{ status: string }>();
  if (!subscriber) return page('Cadastro não encontrado', 'Este endereço não está mais cadastrado.', undefined, 404);
  if (subscriber.status === 'unsubscribed') return page('Inscrição já cancelada', 'Este endereço já não receberá as sequências de e-mail.');
  return page('Cancelar inscrição', 'Confirme abaixo se deseja parar de receber os e-mails desta newsletter.', token);
};

export const POST: APIRoute = async ({ request, locals }) => {
  const env = ((locals as any).cloudflareEnv ?? {});
  const token = await readToken(request);
  const id = await verifyUnsubscribeToken(token, env.ADMIN_SESSION_SECRET);
  if (!id) return page('Link inválido', 'Este link de cancelamento é inválido ou não está mais disponível.', undefined, 400);

  const db = env.DB as D1 | undefined;
  if (!db) return page('Indisponível', 'Não foi possível acessar o cadastro agora. Tente novamente mais tarde.', undefined, 503);
  const subscriber = await db.prepare('SELECT status FROM subscribers WHERE id = ?').bind(id).first<{ status: string }>();
  if (!subscriber) return page('Cadastro não encontrado', 'Este endereço não está mais cadastrado.', undefined, 404);
  await db.prepare("UPDATE subscribers SET status = 'unsubscribed' WHERE id = ? AND status = 'active'").bind(id).run();
  return page('Inscrição cancelada', 'O endereço foi removido das sequências automáticas de e-mail do ClickBanker.');
};
