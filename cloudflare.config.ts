import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.ts' with { type: 'cf-worker' };

export default defineConfig({
    worker: {
        name: 'clickbanker',
        entrypoint,
        compatibilityDate: '2026-12-25',
        compatibilityFlags: ['nodejs_compat'],
        triggers: [
            triggers.scheduled({ schedule: '*/15 * * * *' }),
        ],
        env: {
            SITE_URL: bindings.text('https://clickbanker.ihsantosbitcoin.workers.dev'),
            AI_TEXT_MODEL: bindings.text('@cf/google/gemma-4-26b-a4b-it'),
            // Match the existing production D1 binding without changing its remote metadata.
            DB: bindings.d1({
                id: '49dfbd55-83d5-4e9c-b855-5369f89fb0cb',
                dev: { remote: false },
            }),
            // Runtime credentials are supplied by the protected deployment workflow.
            ADMIN_PASSWORD: bindings.secret(),
            ADMIN_SESSION_SECRET: bindings.secret(),
            CRON_SECRET: bindings.secret(),
            // No remote AI calls during local builds by default. Enable remote:true
            // only when intentionally testing inference and accepting its usage quota.
            AI: bindings.ai({ dev: { remote: false } }),
            ASSETS: bindings.assets(),
        },
    },
});
