import type { APIRoute } from 'astro';

export const prerender = false;

/**
 * Importação ZIP legada gravava diretamente em arquivos do repositório.
 * A nova implementação precisa importar artigos no D1 e mídia no R2.
 */
export const POST: APIRoute = async () => new Response(JSON.stringify({
  error: 'A importação ZIP está temporariamente indisponível durante a migração para D1 e R2. Nenhum arquivo foi alterado.',
  code: 'ZIP_IMPORT_NOT_MIGRATED',
}), {
  status: 503,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
