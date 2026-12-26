import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
    site: process.env.SITE_URL || 'https://example.com',
    output: 'server',
    // Preserve the previous HTML-aware whitespace behavior during the major upgrade.
    compressHTML: true,
    adapter: cloudflare({
        // ClickBanker serves HTTPS and /public images directly; no image transformation binding is needed.
        imageService: 'passthrough',
        session: false,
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
