import type { APIRoute } from 'astro';
import seedProducts from '../../../data/products.json';
import { isSafeImageSource } from '../../../lib/safeImageSource';
import { isSafeImageSource } from '../../../lib/safeImageSource';

export const prerender = false;

type Product = { slug: string; name?: string; hoplink?: string; active?: boolean; [key: string]: unknown };
type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = unknown>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
};
type D1 = {
  prepare(sql: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
};

function isSafeHoplink(value: string): boolean { try { const url = new URL(value); return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password; } catch { return false; } }

const MAX_BODY_BYTES = 5_000_000;
async function readBoundedText(request: Request): Promise<string> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new RangeError('payload-too-large');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError('payload-too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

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

    // Importa o catálogo JSON legado apenas uma vez, mesmo se o catálogo D1 ficar vazio depois.
    const marker = await db.prepare("SELECT setting_json FROM app_settings WHERE setting_key='products_imported'").first();
    if (!marker) {
      const seeds = Array.isArray(seedProducts) ? seedProducts as Product[] : [];
      await db.batch([
        ...seeds.filter((product) => product && typeof product.slug === 'string').map((product) => db.prepare(
          'INSERT OR IGNORE INTO products (slug, data_json, active) VALUES (?, ?, ?)'
        ).bind(
          product.slug,
          JSON.stringify(product),
          product.active === false ? 0 : 1,
        )),
        db.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('products_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
      ]);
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
    const raw = await readBoundedText(request);
    const body = JSON.parse(raw) as { products?: unknown };
    const products = body?.products;
    if (!Array.isArray(products) || products.length > 2000) {
      return json({ error: 'Lista de produtos inválida.' }, 400);
    }

    if (products.length === 0) {
      const existing = await db.prepare('SELECT slug FROM products LIMIT 1').all<{ slug: string }>();
      if ((existing.results ?? []).length > 0) {
        return json({ error: 'A lista vazia não pode desativar todo o catálogo. Preserve os produtos ou faça a remoção individual pelo painel.' }, 409);
      }
    }

    const seen = new Set<string>();
    for (const value of products) {
      const product = value as Product | null;
      if (
        !product ||
        typeof product.slug !== 'string' ||
        product.slug.length > 180 ||
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(product.slug) ||
        typeof product.name !== 'string' ||
        !product.name.trim() || product.name.length > 240 ||
        typeof product.hoplink !== 'string' || product.hoplink.length > 2048 ||
        !isSafeHoplink(product.hoplink) ||
        seen.has(product.slug)
      ) {
        return json({
          error: 'Produto inválido: confira slug, nome, hoplink HTTPS e duplicidades.',
        }, 400);
      }
      if (product.category !== undefined && (typeof product.category !== 'string' || product.category.length > 120)) return json({ error: 'Categoria do produto inválida.' }, 400);
      if (product.price !== undefined && (typeof product.price !== 'string' || product.price.length > 80)) return json({ error: 'Preço do produto inválido.' }, 400);
      if (product.blurb !== undefined && (typeof product.blurb !== 'string' || product.blurb.length > 1000)) return json({ error: 'Resumo do produto muito longo.' }, 400);
      if (product.description !== undefined && (typeof product.description !== 'string' || product.description.length > 20000)) return json({ error: 'Descrição do produto muito longa.' }, 400);
      if (product.image !== undefined && !isSafeImageSource(product.image)) return json({ error: 'Imagem do produto inválida.' }, 400);
      if (product.active !== undefined && typeof product.active !== 'boolean') return json({ error: 'Status do produto inválido.' }, 400);
      if (product.pros !== undefined && (!Array.isArray(product.pros) || product.pros.length > 30 || product.pros.some(v => typeof v !== 'string' || v.length > 500))) return json({ error: 'Lista de vantagens inválida.' }, 400);
      if (product.cons !== undefined && (!Array.isArray(product.cons) || product.cons.length > 30 || product.cons.some(v => typeof v !== 'string' || v.length > 500))) return json({ error: 'Lista de desvantagens inválida.' }, 400);
      if (product.commission !== undefined && (typeof product.commission !== 'number' || !Number.isFinite(product.commission) || product.commission < 0 || product.commission > 100)) return json({ error: 'Comissão inválida.' }, 400);
      if (product.gravity !== undefined && (typeof product.gravity !== 'number' || !Number.isFinite(product.gravity) || product.gravity < 0 || product.gravity > 1000)) return json({ error: 'Gravity inválido.' }, 400);
      if (product.reviewCount !== undefined && (!Number.isInteger(product.reviewCount) || product.reviewCount < 0 || product.reviewCount > 100000000)) return json({ error: 'Quantidade de avaliações inválida.' }, 400);
      seen.add(product.slug);
    }

    // Desativa os registros ausentes sem removê-los fisicamente: landing_pages
    // pode manter referências ao slug e a chave estrangeira deve continuar íntegra.
    const statements: D1PreparedStatement[] = [
      db.prepare('UPDATE products SET active = 0').bind(),
      db.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES('products_imported','true') ON CONFLICT(setting_key) DO NOTHING"),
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
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'Lista de produtos muito grande.' }, 413);
    return json({ error: 'Não foi possível salvar os produtos no D1.' }, 500);
  }
};
