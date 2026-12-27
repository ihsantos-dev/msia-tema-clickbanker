import type { APIRoute } from 'astro';
import { sendTransactionalEmail } from '../../../plugins/email-list/brevo-api';
import siteConfigFallback from '../../../data/siteConfig.json';
import { readRuntimeSetting } from '../../../lib/runtimeSettings';
import { createUnsubscribeToken } from '../../../lib/unsubscribe';

export const prerender = false;
// Três envios por execução: no pior caso, cada chamada à Brevo espera até 15 s.
// O Cron do Workers tem limite de 15 minutos de duração; a margem evita estourá-lo.
const MAX_SENDS_PER_RUN = 3;

type Subscriber = { id: number; email: string; subscribed_at: string };
type D1BoundStatement = {
  all<T = unknown>(): Promise<{ results?: T[] }>;
  first<T = unknown>(): Promise<T | null>;
  run(): Promise<unknown>;
};
type D1 = {
  prepare(sql: string): { bind(...values: unknown[]): D1BoundStatement };
  batch(statements: D1BoundStatement[]): Promise<Array<{ results?: unknown[] }>>;
};

async function sequenceIdempotencyKey(subscriberId: number, sequenceKey: string): Promise<string> {
  // UUID v5 determinístico: o mesmo assinante/sequência reutiliza a mesma chave
  // ao repetir uma chamada após timeout ou interrupção do Worker.
  const namespace = Uint8Array.from([
    0x6b, 0xa7, 0xb8, 0x10, 0x9d, 0xad, 0x11, 0xd1,
    0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8,
  ]);
  const name = new TextEncoder().encode(`clickbanker:subscriber:${subscriberId}:sequence:${sequenceKey}`);
  const input = new Uint8Array(namespace.length + name.length);
  input.set(namespace);
  input.set(name, namespace.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', input));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const GET: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  const env = ((locals as any).cloudflareEnv ?? {});
  const cronSecret = env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return json({ success: false, message: 'Não autorizado.' }, 401);
  }

  // Fail-closed: a sequência automática só pode enviar quando houver opt-in
  // explícito no ambiente do Worker. Ausência da variável significa desativado.
  if (env.ENABLE_EMAIL_SEQUENCES !== 'true') {
    return json({ processed: 0, sent: 0, failed: 0, reason: 'email_sequences_disabled' });
  }

  const db = env.DB as D1 | undefined;
  if (!db) return json({ success: false, message: 'Banco D1 indisponível.' }, 503);

  try {
    const stored = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key = ?')
      .bind('email_sequences').first<{ setting_json: string }>();
    const parsed = stored?.setting_json ? JSON.parse(stored.setting_json) : [];
    const sequences = Array.isArray(parsed) ? parsed : [];
    const apiKey = env.BREVO_API_KEY || '';
    const sessionSecret = env.ADMIN_SESSION_SECRET;
    const siteUrl = typeof env.SITE_URL === 'string' ? env.SITE_URL : '';
    let unsubscribeBase: URL;
    try { unsubscribeBase = new URL(siteUrl); } catch { return json({ processed: 0, sent: 0, failed: 0, reason: 'invalid_site_url' }, 503); }
    if (unsubscribeBase.protocol !== 'https:' || unsubscribeBase.username || unsubscribeBase.password || typeof sessionSecret !== 'string' || new TextEncoder().encode(sessionSecret).byteLength < 32) {
      return json({ processed: 0, sent: 0, failed: 0, reason: 'unsubscribe_not_configured' }, 503);
    }
    if (!sequences.length) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_sequences' });
    if (!apiKey) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_api_key' });

    const siteConfig = await readRuntimeSetting<any>(locals, 'siteConfig', siteConfigFallback);
    const senderEmail = env.NEWSLETTER_SENDER_EMAIL || siteConfig?.contact?.email || '';
    const senderName = env.NEWSLETTER_SENDER_NAME || siteConfig?.name || 'Newsletter';
    if (!senderEmail) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_sender_email' });

    const eligibleSequences = sequences.map((sequence: any, index: number) => {
      const delayDays = Number(sequence?.delayDays);
      if (!Number.isInteger(delayDays) || delayDays < 0 || delayDays > 3650) return null;
      const rawSequenceId = typeof sequence.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(sequence.id)
        ? sequence.id : `legacy_${index}`;
      const sequenceKey = rawSequenceId.startsWith('legacy_')
        ? rawSequenceId.slice('legacy_'.length) : rawSequenceId;
      const eligibleBefore = new Date(Date.now() - delayDays * 24 * 60 * 60 * 1000).toISOString();
      const statement = db.prepare(
        `SELECT s.id, s.email
         FROM subscribers s
         LEFT JOIN email_sequence_sends e
           ON e.subscriber_id = s.id AND e.sequence_key = ?
         WHERE s.status = 'active'
           AND s.subscribed_at <= ?
           AND (
             e.id IS NULL OR (
               e.success = 0
               AND (e.error_message IS NULL OR (
                 e.error_message NOT LIKE 'delivery_unknown:%'
                 AND e.error_message NOT LIKE 'permanent:%'
               ))
               AND e.sent_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')
             )
           )
         ORDER BY s.id
         LIMIT ?`
      ).bind(sequenceKey, eligibleBefore, MAX_SENDS_PER_RUN);
      return { sequence, sequenceKey, statement };
    }).filter((item: any) => item !== null) as Array<{
      sequence: any;
      sequenceKey: string;
      statement: D1BoundStatement;
    }>;

    if (!eligibleSequences.length) {
      return json({ processed: 0, sent: 0, failed: 0, reason: 'no_eligible_sequences' });
    }

    // Executa as consultas de elegibilidade em um único subrequest D1 batch,
    // importante para manter o limite de subrequests do Workers Free.
    const candidateResults = await db.batch(eligibleSequences.map(item => item.statement));

    let processed = 0, sent = 0, failed = 0;
    for (let index = 0; index < eligibleSequences.length && processed < MAX_SENDS_PER_RUN; index++) {
      const { sequence, sequenceKey } = eligibleSequences[index];
      const candidates = (candidateResults[index]?.results ?? []) as Subscriber[];

      for (const sub of candidates) {
        if (processed >= MAX_SENDS_PER_RUN) break;

        // Reserva atômica por assinante/sequência para impedir envios concorrentes.
        const claim = await db.prepare(
          "INSERT INTO email_sequence_sends (subscriber_id, sequence_key, sent_at, success, error_message) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 0, 'processing') ON CONFLICT(subscriber_id, sequence_key) DO NOTHING"
        ).bind(sub.id, sequenceKey).run();
        let claimed = Number((claim as any)?.meta?.changes || 0) > 0;

        // Reabre apenas falhas recuperáveis ou reservas interrompidas antigas.
        // Entregas ambíguas e erros permanentes exigem conferência manual.
        if (!claimed) {
          const retry = await db.prepare(
            "UPDATE email_sequence_sends SET sent_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), error_message='processing' WHERE subscriber_id=? AND sequence_key=? AND success=0 AND (error_message IS NULL OR (error_message NOT LIKE 'delivery_unknown:%' AND error_message NOT LIKE 'permanent:%')) AND sent_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')"
          ).bind(sub.id, sequenceKey).run();
          claimed = Number((retry as any)?.meta?.changes || 0) > 0;
        }
        if (!claimed) continue;

        processed++;
        const htmlContent = String(sequence.body || '').split('\n')
          .map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</p>`).join('');
        const idempotencyKey = await sequenceIdempotencyKey(sub.id, sequenceKey);
        const unsubscribeToken = await createUnsubscribeToken(sub.id, sessionSecret);
        const unsubscribeUrl = new URL('/api/unsubscribe', unsubscribeBase);
        unsubscribeUrl.searchParams.set('token', unsubscribeToken);
        const emailHtml = `${htmlContent}<hr><p style="font-size:12px;color:#666">Você está recebendo esta mensagem porque se inscreveu na newsletter. <a href="${unsubscribeUrl.toString()}">Cancelar inscrição</a>.</p>`;
        const result = await sendTransactionalEmail(
          apiKey, sub.email, String(sequence.subject || ''), emailHtml, senderEmail, senderName, idempotencyKey,
        );

        await db.prepare(
          "UPDATE email_sequence_sends SET sent_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), success=?, provider_message_id=?, error_message=? WHERE subscriber_id=? AND sequence_key=?"
        ).bind(
          result.success ? 1 : 0,
          result.success ? result.messageId || null : null,
          result.success ? null : result.deliveryUnknown ? `delivery_unknown: ${result.message}` : result.retryable ? `retryable: ${result.message}` : `permanent: ${result.message}`,
          sub.id,
          sequenceKey,
        ).run();

        if (result.success) sent++;
        else failed++;
      }
    }

    return json({ processed, sent, failed });
  } catch {
    return json({ success: false, message: 'Falha ao processar a sequência de e-mails no D1.' }, 500);
  }
};
