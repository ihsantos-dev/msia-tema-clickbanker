import worker from '../dist/_worker.js/index.js';

type Env = {
  SITE_URL?: string;
  CRON_SECRET?: string;
};

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return worker.fetch(request, env, ctx);
  },

  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil((async () => {
      const baseUrl = env.SITE_URL || 'https://example.com';
      const response = await worker.fetch(
        new Request(new URL('/api/cron/process-sequences', baseUrl), {
          method: 'GET',
          headers: { Authorization: `Bearer ${env.CRON_SECRET || ''}` },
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
};
