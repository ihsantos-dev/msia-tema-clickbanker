import type { APIRoute } from 'astro';

export const prerender = false;

// A rota antiga de mídia R2 fica desativada no modo sem R2.
// Imagens devem usar URLs HTTPS externas ou arquivos versionados em /public.
export const GET: APIRoute = async () => new Response('Media storage is not enabled. Use an external HTTPS image URL or a static /public asset.', {
  status: 404,
  headers: {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  },
});
