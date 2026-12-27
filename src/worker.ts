import { handle } from '@astrojs/cloudflare/handler';

type Env = {
  SITE_URL?: string;
  CRON_SECRET?: string;
  ENABLE_EMAIL_SEQUENCES?: string;
  DB: D1Database;
  AI: Ai;
  ASSETS: Fetcher;
};

function getCronBaseUrl(env: Env): URL {
  if (!env.SITE_URL || !env.CRON_SECRET) {
    throw new Error('Cron não configurado: defina SITE_URL e CRON_SECRET nos ambientes do Worker.');
  }

  let url: URL;
  try {
    url = new URL(env.SITE_URL);
  } catch {
    throw new Error('SITE_URL inválida para execução do Cron.');
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.hostname === 'example.com') {
    throw new Error('SITE_URL deve ser a URL HTTPS real do site, sem credenciais ou domínio de exemplo.');
  }

  return url;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return handle(request, env, ctx);
  },

  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    // Não executa o processamento automático sem opt-in explícito.
    if (env.ENABLE_EMAIL_SEQUENCES !== 'true') return;
    ctx.waitUntil((async () => {
      const baseUrl = getCronBaseUrl(env);
      const response = await handle(
        new Request(new URL('/api/cron/process-sequences', baseUrl), {
          method: 'GET',
          headers: { Authorization: `Bearer ${env.CRON_SECRET}` },
        }),
        env,
        ctx,
      );
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`Falha no cron de newsletter: HTTP ${response.status} ${detail.slice(0, 200)}`);
      }
    })());
  },
} satisfies ExportedHandler<Env>;
