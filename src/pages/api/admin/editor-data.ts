import type { APIRoute } from 'astro';
import authors from '../../../data/authors.json';
import categories from '../../../data/categories.json';
import siteConfig from '../../../data/siteConfig.json';

export const prerender = false;
export const GET: APIRoute = async ({ url }) => {
  const type = url.searchParams.get('type');
  const data = type === 'authors' ? authors : type === 'categories' ? categories : type === 'siteConfig' ? siteConfig : null;
  if (!data) return new Response(JSON.stringify({ error: 'Tipo de conteúdo inválido.' }), {
    status: 400, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  return new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};
