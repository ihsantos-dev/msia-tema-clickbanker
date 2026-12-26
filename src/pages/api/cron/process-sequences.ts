import type { APIRoute } from 'astro';
import { sendTransactionalEmail } from '../../../plugins/email-list/brevo-api';
import siteConfigFallback from '../../../data/siteConfig.json';
import { readRuntimeSetting } from '../../../lib/runtimeSettings';

export const prerender = false;
const MAX_SENDS_PER_RUN = 250;

type Subscriber = { id: number; email: string; subscribed_at: string };
type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results?: T[] }>;
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

export const GET: APIRoute = async ({ request, locals }) => {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  const env = (locals as any).runtime?.env ?? {};
  const cronSecret = env.CRON_SECRET;
  if (!cronSecret || request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return json({ success: false, message: 'Não autorizado.' }, 401);
  }

  const db = env.DB as D1 | undefined;
  if (!db) return json({ success: false, message: 'Banco D1 indisponível.' }, 503);

  try {
    const stored = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key = ?').bind('email_sequences').first<{ setting_json: string }>();
    const sequences = stored?.setting_json ? JSON.parse(stored.setting_json) : [];
    const apiKey = env.BREVO_API_KEY || '';
    if (!sequences.length) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_sequences' });
    if (!apiKey) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_api_key' });

    const siteConfig = await readRuntimeSetting<any>(locals, 'siteConfig', siteConfigFallback);
    const senderEmail = env.NEWSLETTER_SENDER_EMAIL || siteConfig?.contact?.email || '';
    const senderName = env.NEWSLETTER_SENDER_NAME || siteConfig?.name || 'Newsletter';
    if (!senderEmail) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_sender_email' });

    const subscribers = await db.prepare(
      "SELECT id, email, subscribed_at FROM subscribers WHERE status = 'active' ORDER BY id"
    ).bind().all<Subscriber>();
    const subs = subscribers.results ?? [];
    if (!subs.length) return json({ processed: 0, sent: 0, failed: 0, reason: 'no_subscribers' });

    let processed = 0, sent = 0, failed = 0;
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;

    outer: for (const sub of subs) {
      const subscribedAt = new Date(sub.subscribed_at).getTime();
      if (!Number.isFinite(subscribedAt)) continue;
      const daysSince = (now - subscribedAt) / day;

      for (let index = 0; index < sequences.length; index++) {
        const sequence = sequences[index];
        const delayDays = Number(sequence.delayDays);
        if (!Number.isFinite(delayDays) || daysSince < delayDays) continue;

        if (processed >= MAX_SENDS_PER_RUN) break outer;

        // Reserva atômica por assinante/sequência para impedir que execuções
        // concorrentes do Cron enviem o mesmo e-mail ao mesmo tempo.
        const rawSequenceId = typeof sequence.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(sequence.id) ? sequence.id : `legacy_${index}`;
        const sequenceKey = rawSequenceId.startsWith('legacy_') ? rawSequenceId.slice('legacy_'.length) : rawSequenceId;
        const claim = await db.prepare(
          "INSERT INTO email_sequence_sends (subscriber_id, sequence_key, sent_at, success, error_message) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), 0, 'processing') ON CONFLICT(subscriber_id, sequence_key) DO NOTHING"
        ).bind(sub.id, sequenceKey).run();
        let claimed = Number((claim as any)?.meta?.changes || 0) > 0;

        // Uma tentativa que falhou (ou ficou interrompida) pode ser retomada
        // após 15 minutos. A atualização condicional também funciona como lock.
        if (!claimed) {
          const retry = await db.prepare(
            "UPDATE email_sequence_sends SET sent_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), error_message='processing' WHERE subscriber_id=? AND sequence_key=? AND success=0 AND sent_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now','-15 minutes')"
          ).bind(sub.id, sequenceKey).run();
          claimed = Number((retry as any)?.meta?.changes || 0) > 0;
        }
        if (!claimed) continue;

        processed++;
        const htmlContent = String(sequence.body || '').split('\n')
          .map(line => `<p>${line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</p>`).join('');
        const result = await sendTransactionalEmail(
          apiKey, sub.email, String(sequence.subject || ''), htmlContent, senderEmail, senderName,
        );

        await db.prepare(
          "UPDATE email_sequence_sends SET sent_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'), success=?, provider_message_id=?, error_message=? WHERE subscriber_id=? AND sequence_key=?"
        ).bind(
          result.success ? 1 : 0,
          result.success ? result.messageId || null : null,
          result.success ? null : result.message,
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
