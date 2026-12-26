import type { APIRoute } from 'astro';
import seedProducts from '../../../data/products.json';

export const prerender = false;

type Product = { slug: string; name?: string; hoplink?: string; active?: boolean; [key: string]: unknown };
type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};
type D1 = {
  prepare(sql: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export const GET: APIRoute = async ({ locals }) => {
  const db = (locals as any).runtime?.env?.DB as D1 | undefined;
  if (!db) return json({ error: 'Banco D1 indisponível.' }, 503);

  try {
    let rows = await db.prepare(
      'SELECT slug, data_json FROM products ORDER BY updated_at DESC'
    ).bind().all<{ slug: string; data_json: string }>();

    // Importa o catálogo público legado uma única vez, quando a tabela está vazia.
    if (!rows.results?.length) {
      const seeds = Array.isArray(seedProducts) ? seedProducts as Product[] : [];
      if (seeds.length) {
        await db.batch(seeds.map((product) => db.prepare(
          'INSERT OR IGNORE INTO products (slug, data_json, active) VALUES (?, ?, ?)'
        ).bind(
          product.slug,
          JSON.stringify(product),
          product.active === false ? 0 : 1,
        )));
      }
      rows = await db.prepare(
        'SELECT slug, data_json FROM products ORDER BY updated_at DESC'
      ).bind().all<{ slug: string; data_json: string }>();
    }

    const products = (rows.results ?? []).flatMap((row) => {
      try {
        const product = JSON.parse(row.data_json);
        return product && typeof product === 'object' ? [product] : [];
      } catch {
        return [];
      }
    });
    return json({ products });
  } catch {
    return json({ error: 'Não foi possível carregar os produtos no D1.' }, 500);
  }
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const db = (locals as any).runtime?.env?.DB as D1 | undefined;
  if (!db) return json({ error: 'Banco D1 indisponível.' }, 503);

  try {
    const body = await request.json() as { products?: unknown };
    const products = body?.products;
    if (!Array.isArray(products) || products.length > 2000) {
      return json({ error: 'Lista de produtos inválida.' }, 400);
    }

    const seen = new Set<string>();
    for (const value of products) {
      const product = value as Product | null;
      if (
        !product ||
        typeof product.slug !== 'string' ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug) ||
        typeof product.name !== 'string' ||
        !product.name.trim() ||
        typeof product.hoplink !== 'string' ||
        !/^https:\/\//i.test(product.hoplink) ||
        seen.has(product.slug)
      ) {
        return json({
          error: 'Produto inválido: confira slug, nome, hoplink HTTPS e duplicidades.',
        }, 400);
      }
      seen.add(product.slug);
    }

    // Desativa os registros ausentes sem removê-los fisicamente: landing_pages
    // pode manter referências ao slug e a chave estrangeira deve continuar íntegra.
    const statements: D1PreparedStatement[] = [
      db.prepare('UPDATE products SET active = 0').bind(),
      ...products.map((product: Product) => db.prepare(
        "INSERT INTO products (slug, data_json, active, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(slug) DO UPDATE SET data_json = excluded.data_json, active = excluded.active, updated_at = excluded.updated_at"
      ).bind(
        product.slug,
        JSON.stringify(product),
        product.active === false ? 0 : 1,
      )),
    ];

    await db.batch(statements);
    return json({ ok: true, count: products.length });
  } catch {
    return json({ error: 'Não foi possível salvar os produtos no D1.' }, 500);
  }
};
