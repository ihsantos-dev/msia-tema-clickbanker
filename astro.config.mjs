import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
    site: process.env.SITE_URL || 'https://clickbanker.ihsantosbitcoin.workers.dev',
    output: 'server',
    // Preserve the previous HTML-aware whitespace behavior during the major upgrade.
    compressHTML: true,
    // The project does not use Astro Sessions; avoid provisioning a KV namespace.
    session: false,
    adapter: cloudflare({
        // ClickBanker serves HTTPS and /public images directly; no image transformation binding is needed.
        imageService: 'passthrough',
        // No static routes need the Workers runtime during build; keep prerendering offline.
        prerenderEnvironment: 'node',
    }),
    integrations: [
        react(),
        sitemap(),
    ],
    vite: {
        optimizeDeps: {
            include: ['marked'],
        },
    },
});
