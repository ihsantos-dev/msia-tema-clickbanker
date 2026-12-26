import type { APIRoute } from 'astro';

export const prerender = false;

// ClickBanker opera sem R2. Uploads são desativados explicitamente;
// o CMS continua aceitando URLs HTTPS externas e arquivos em /public.
export const POST: APIRoute = async () => new Response(JSON.stringify({
  error: 'Upload de arquivos está desativado neste ambiente sem R2. Use uma URL HTTPS de imagem ou um arquivo estático em /public.',
  code: 'MEDIA_UPLOAD_DISABLED',
}), {
  status: 410,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  },
});
