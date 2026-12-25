import type { APIRoute } from 'astro';
import seedProducts from '../../../data/products.json';

export const prerender = false;

type Product = { slug: string; active?: boolean; [key: string]: unknown };
type D1 = {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results?: T[] }>;
      run(): Promise<unknown>;
    };
  };
  batch<T = unknown>(statements: Array<ReturnType<D1['prepare']> extends never ? never : any>): Promise<T[]>;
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
    let rows = await db.prepare('SELECT slug, data_json FROM products ORDER BY updated_at DESC')
      .bind().all<{ slug: string; data_json: string }>();

    // Importação inicial idempotente do catálogo público versionado.
    if (!(rows.results?.length)) {
      const seeds = Array.isArray(seedProducts) ? seedProducts as Product[] : [];
      if (seeds.length) {
        await db.batch(seeds.map((product) => db.prepare(
          "INSERT OR IGNORE INTO products (slug, data_json, active) VALUES (?, ?, ?)"
        ).bind(product.slug, JSON.stringify(product), product.active === false ? 0 : 1)));
      }
      rows = await db.prepare('SELECT slug, data_json FROM products ORDER BY updated_at DESC')
        .bind().all<{ slug: string; data_json: string }>();
    }

    const products = (rows.results ?? []).map(row => {
      try { return JSON.parse(row.data_json); } catch { return null; }
    }).filter(Boolean);
    return json({ products });
  } catch {
    return json({ error: 'Não foi possível carregar os produtos no D1.' }, 500);
  }
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const db = (locals as any).runtime?.env?.DB as D1 | undefined;
  if (!db) return json({ error: 'Banco D1 indisponível.' }, 503);
  try {
    const body = await request.json();
    const products = body?.products;
    if (!Array.isArray(products) || products.length > 2000) {
      return json({ error: 'Lista de produtos inválida.' }, 400);
    }
    const seen = new Set<string>();
    for (const p of products) {
      if (!p || typeof p.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug) ||
          typeof p.name !== 'string' || typeof p.hoplink !== 'string' ||
          !/^https:\/\//i.test(p.hoplink) || seen.has(p.slug)) {
        return json({ error: 'Produto inválido: confira slug, nome, hoplink HTTPS e duplicidades.' }, 400);
      }
      seen.add(p.slug);
    }

    // Desativa primeiro; não exclui registros porque landing_pages pode
    // referenciar produtos e a FK deve permanecer íntegra.
    const statements = [
      db.prepare('UPDATE products SET active = 0').bind(),
      ...products.map((p: Product) => db.prepare(
        "INSERT INTO products (slug, data_json, active, updated_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(slug) DO UPDATE SET data_json = excluded.data_json, active = excluded.active, updated_at = excluded.updated_at"
      ).bind(p.slug, JSON.stringify(p), p.active === false ? 0 : 1)),
    ];
    await db.batch(statements);
    return json({ ok: true, count: products.length });
  } catch {
    return json({ error: 'Não foi possível salvar os produtos no D1.' }, 500);
  }
};
