import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import siteConfigFallback from '../../../../../data/siteConfig.json';
import { readRuntimeSetting } from '../../../../../lib/runtimeSettings';
import { sendTransactionalEmail } from '../../../../../plugins/email-list/brevo-api';

export const prerender = false;

const MAX_REQUEST_BYTES = 110_000;
async function readBoundedJson(request: Request): Promise<any | null> {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BYTES) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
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
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { return null; }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  const env = cloudflareEnv;
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) {
    return json({ success: false, message: 'Não autorizado.' }, 401);
  }

  try {
    const body = await readBoundedJson(request) as { to?: string; subject?: string; htmlContent?: string } | null;
    if (!body) return json({ success: false, message: 'Requisição inválida ou maior que 110 KB.' }, 413);
    const to = typeof body.to === 'string' ? body.to.trim() : '';
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const htmlContent = typeof body.htmlContent === 'string' ? body.htmlContent : '';
    if (!to || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to) || !subject || !htmlContent || subject.length > 200 || htmlContent.length > 100000) {
      return json({ success: false, message: 'Informe um e-mail válido, assunto de até 200 caracteres e conteúdo de até 100 KB.' }, 400);
    }
    if (!env.BREVO_API_KEY) {
      return json({ success: false, message: 'Configure o Secret BREVO_API_KEY no Worker.' }, 503);
    }
    const siteConfig = await readRuntimeSetting<any>(locals, 'siteConfig', siteConfigFallback);
    const senderEmail = env.NEWSLETTER_SENDER_EMAIL || siteConfig?.contact?.email;
    const senderName = env.NEWSLETTER_SENDER_NAME || siteConfig?.name || 'Newsletter';
    if (!senderEmail) {
      return json({ success: false, message: 'Configure NEWSLETTER_SENDER_EMAIL no Worker.' }, 503);
    }
    const result = await sendTransactionalEmail(env.BREVO_API_KEY, to, subject, htmlContent, senderEmail, senderName);
    return json(result, result.success ? 200 : 400);
  } catch {
    return json({ success: false, message: 'Não foi possível enviar o e-mail.' }, 500);
  }
};
