import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
    site: process.env.SITE_URL || 'https://example.com',
    output: 'server',
    adapter: cloudflare(),
    integrations: [
        react(),
        tailwind({ applyBaseStyles: false }),
        sitemap(),
    ],
    vite: {
        optimizeDeps: {
            include: ['marked'],
        },
    },
});
