import { env as cloudflareEnv } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { readData } from '../../lib/readData';
import type { Product } from '../../lib/products';

export const prerender = false;

type D1Database = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T = unknown>(): Promise<T | null>;
      run(): Promise<unknown>;
    };
  };
};

export const GET: APIRoute = async ({ params, request, locals }) => {
  const slug = params.slug;
  if (!slug || typeof slug !== 'string') {
    return new Response('Bad request: missing slug', { status: 400 });
  }

  const env = cloudflareEnv;
  const db = env.DB as D1Database | undefined;
  let product: Product | null = null;

  // D1 é a fonte prioritária no Worker. O JSON legado permanece como
  // fallback temporário durante a migração do painel administrativo.
  if (db) {
    try {
      const row = await db.prepare(
        'SELECT data_json, active FROM products WHERE slug = ? LIMIT 1'
      ).bind(slug).first<{ data_json: string; active: number }>();
      if (row?.active === 1) {
        const parsed = JSON.parse(row.data_json) as Product;
        if (parsed.slug === slug && parsed.active && parsed.hoplink) product = parsed;
      }
    } catch {
      // Com D1 configurado, falhas de leitura devem falhar de forma segura.
    }
  } else {

    const products = readData('products.json', []) as Product[];
    product = Array.isArray(products)
      ? products.find(p => p.slug === slug && p.active && p.hoplink) ?? null
      : null;
  }

  if (!product?.hoplink) {
    return new Response('Produto não encontrado ou inativo.', {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (db) {
    try {
      await db.prepare(
        'INSERT INTO clicks (product_slug, referer, user_agent) VALUES (?, ?, ?)'
      ).bind(
        slug,
        request.headers.get('referer')?.slice(0, 1000) ?? null,
        request.headers.get('user-agent')?.slice(0, 500) ?? null,
      ).run();
    } catch {
      // A falha de analytics nunca deve impedir o redirecionamento afiliado.
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: product.hoplink,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': 'no-referrer',
    },
  });
};
