import type { APIRoute } from 'astro';
import { validateSession } from '../../../../lib/auth';
import { consumeAiGenerationSlot } from '../../../../lib/aiGenerationLimit';

export const prerender = false;

type D1Statement = { bind(...values: unknown[]): D1Statement; all<T = unknown>(): Promise<{ results?: T[] }> };
type D1 = { prepare(sql: string): D1Statement };

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function readLimited(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const env = ((locals as any).cloudflareEnv ?? {});
    const cookie = request.headers.get('cookie') || '';
    const token = cookie.split(';').map(part => part.trim()).find(part => part.startsWith('admin_session='))?.slice('admin_session='.length);
    let session = '';
    try { session = token ? decodeURIComponent(token) : ''; } catch { return json({ error: 'Sessão inválida.' }, 401); }
    if (!await validateSession(session, env.ADMIN_SESSION_SECRET)) return json({ error: 'Não autorizado.' }, 401);
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return json({ error: 'Origem inválida.' }, 403);
    if (!env.DB || !env.AI) return json({ error: 'D1 ou Workers AI não configurado.' }, 503);

    const raw = await readLimited(request, 8 * 1024);
    if (raw === null) return json({ error: 'Solicitação muito grande.' }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return json({ error: 'JSON inválido.' }, 400); }
    const slugs = Array.isArray(body.slugs) ? [...new Set(body.slugs.filter((v): v is string => typeof v === 'string'))] : [];
    if (slugs.length < 2 || slugs.length > 5 || slugs.some(s => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))) {
      return json({ error: 'Selecione de 2 a 5 produtos válidos.' }, 400);
    }

    const placeholders = slugs.map(() => '?').join(',');
    const rows = await (env.DB as D1).prepare(`SELECT slug, data_json FROM products WHERE active = 1 AND slug IN (${placeholders})`).bind(...slugs).all<{ slug: string; data_json: string }>();
    const products = (rows.results ?? []).flatMap(row => {
      try {
        const p = JSON.parse(row.data_json);
        if (!p || typeof p !== 'object') return [];
        return [{
          slug: row.slug,
          name: String(p.name || '').slice(0, 240),
          category: String(p.category || '').slice(0, 120),
          vendor: String(p.vendor || '').slice(0, 120),
          price: String(p.price || '').slice(0, 80),
          originalPrice: String(p.originalPrice || '').slice(0, 80),
          rating: String(p.rating || '').slice(0, 20),
          reviewCount: Number.isInteger(p.reviewCount) ? p.reviewCount : null,
          blurb: String(p.blurb || '').slice(0, 1000),
          description: String(p.description || '').slice(0, 3000),
          pros: Array.isArray(p.pros) ? p.pros.filter((x: unknown) => typeof x === 'string').slice(0, 10).map((x: string) => x.slice(0, 300)) : [],
          cons: Array.isArray(p.cons) ? p.cons.filter((x: unknown) => typeof x === 'string').slice(0, 10).map((x: string) => x.slice(0, 300)) : [],
          bestFor: String(p.bestFor || '').slice(0, 300),
        }];
      } catch { return []; }
    });
    if (products.length !== slugs.length) return json({ error: 'Um ou mais produtos não existem ou estão inativos. Atualize a lista e tente novamente.' }, 409);

    const quota = await consumeAiGenerationSlot(env.DB);
    if (!quota.allowed) return json({ code: 'AI_GENERATION_RATE_LIMITED', error: 'Limite de IA atingido: são permitidas 3 gerações por hora para todo o painel administrativo.' }, 429);

    const model = typeof env.AI_TEXT_MODEL === 'string' && env.AI_TEXT_MODEL.trim() ? env.AI_TEXT_MODEL.trim() : '@cf/google/gemma-4-26b-a4b-it';
    const result = await env.AI.run(model, {
      messages: [
        { role: 'system', content: 'Você é um analista editorial de produtos. Compare somente os dados fornecidos. Nunca invente características, preços, avaliações, garantia, disponibilidade, resultados ou superioridade. Se um campo estiver ausente, escreva “não informado”. Diferencie fatos fornecidos de observações editoriais. Responda em português do Brasil em Markdown.' },
        { role: 'user', content: 'Crie uma comparação imparcial dos produtos abaixo. Estruture em: resumo executivo; tabela textual de diferenças; pontos fortes e limitações comprovados de cada opção; para quem cada produto pode fazer sentido (somente quando sustentado pelos dados); informações que faltam confirmar; conclusão neutra sem declarar vencedor quando os dados não permitirem. Não acrescente dados externos.\n\nDados cadastrados:\n' + JSON.stringify(products) },
      ],
      max_tokens: 1800,
      temperature: 0.25,
    });
    const comparison = result?.response;
    if (typeof comparison !== 'string' || !comparison.trim()) return json({ error: 'A IA não retornou uma comparação. Tente novamente.' }, 502);
    return json({ success: true, comparison: comparison.trim(), products: products.map(p => ({ slug: p.slug, name: p.name })), model });
  } catch {
    return json({ error: 'Não foi possível comparar os produtos. Verifique D1 e Workers AI.' }, 502);
  }
};
