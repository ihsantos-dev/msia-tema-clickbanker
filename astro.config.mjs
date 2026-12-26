import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwind from '@astrojs/tailwind';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
    site: process.env.SITE_URL || 'https://example.com',
    output: 'server',
    // O site usa imagens HTTPS/assets estáticos diretamente; não precisa do otimizador Sharp.
    // Passthrough evita processar AVIF não confiável no runtime/build.
    adapter: cloudflare({ imageService: 'passthrough' }),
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
