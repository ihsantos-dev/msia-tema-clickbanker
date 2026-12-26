import { bindings, defineConfig, triggers } from 'cf/config';
import * as entrypoint from './src/worker.ts' with { type: 'cf-worker' };

export default defineConfig(({ isPreview }) => ({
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
            DB: bindings.d1({
                name: 'clickbanker-db',
                id: '49dfbd55-83d5-4e9c-b855-5369f89fb0cb',
            }),
            // Workers AI has no local simulator. Omit it from the temporary
            // prerender preview to avoid remote inference/auth during CI.
            // The production Worker still receives the real AI binding.
            AI: isPreview ? false : bindings.ai(),
            ASSETS: bindings.assets(),
        },
    },
}));
