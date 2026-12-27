import type { APIRoute } from 'astro';
import { validateSession } from '../../../lib/auth';
import { consumeAiGenerationSlot } from '../../../lib/aiGenerationLimit';

export const prerender = false;
const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';

async function readBodyLimited(request: Request, maxBytes: number): Promise<string | null> {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) return null;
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
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  try {
    const env = ((locals as any).cloudflareEnv ?? {});
    const cookie = request.headers.get('cookie') || '';
    const token = cookie.split(';').map(part => part.trim()).find(part => part.startsWith('admin_session='))?.slice('admin_session='.length);
    let session = '';
    try { session = token ? decodeURIComponent(token) : ''; } catch { return json({ success: false, error: 'Sessão inválida.' }, 401); }
    if (!await validateSession(session, env.ADMIN_SESSION_SECRET)) return json({ success: false, error: 'Não autorizado.' }, 401);
    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) return json({ success: false, error: 'Origem inválida.' }, 403);
    if (!env.AI) return json({ success: false, error: 'Binding Workers AI não configurado.' }, 503);
    if (!env.DB) return json({ success: false, error: 'Binding D1 necessário para controlar o limite de IA.' }, 503);
    const raw = await readBodyLimited(request, 8 * 1024);
    if (raw === null) return json({ success: false, error: 'Solicitação muito grande.' }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return json({ success: false, error: 'JSON inválido.' }, 400); }
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const audience = typeof body.audience === 'string' ? body.audience.trim() : '';
    const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
    const intents = ['informacional', 'comercial', 'transacional'];
    const intent = typeof body.intent === 'string' && intents.includes(body.intent) ? body.intent : 'informacional';
    if (!topic || topic.length > 180 || audience.length > 120 || keyword.length > 100) return json({ success: false, error: 'Informe um assunto válido (até 180 caracteres) e público de até 120 caracteres.' }, 400);
    const quota = await consumeAiGenerationSlot(env.DB);
    if (!quota.allowed) return json({ success: false, code: 'AI_GENERATION_RATE_LIMITED', error: 'Limite de IA atingido: são permitidas 3 gerações por hora para todo o painel administrativo.' }, 429);
    const model = typeof env.AI_TEXT_MODEL === 'string' && env.AI_TEXT_MODEL.trim() ? env.AI_TEXT_MODEL.trim() : DEFAULT_MODEL;
    const prompt = [
      'Crie um briefing SEO editorial em português do Brasil, claro e prático.',
      'Não alegue ter consultado Google, ferramentas de palavras-chave ou dados externos.',
      'Não invente volume de busca, CPC, dificuldade, posição, estatísticas, estudos ou fontes.',
      'Separe hipóteses editoriais de fatos que precisam de verificação.',
      'Inclua: palavra-chave principal sugerida; 6 palavras-chave secundárias e variações semânticas; intenção de busca; 3 títulos; meta description (até 155 caracteres); slug; estrutura H1/H2/H3; 5 perguntas frequentes; ideias de links internos por tema; checklist de qualidade e conversão sem promessas enganosas.',
      'Evite repetição artificial de palavras-chave e priorize resolver a dúvida do leitor.',
      'Assunto: ' + topic,
      'Palavra-chave principal informada pelo usuário: ' + (keyword || 'sugerir a mais adequada'),
      'Público-alvo: ' + (audience || 'não especificado'),
      'Objetivo: ' + intent,
    ].join('\n');
    const generated = await env.AI.run(model, {
      messages: [
        { role: 'system', content: 'Você é estrategista editorial SEO. Produza recomendações honestas, úteis e acionáveis. Não simule métricas nem pesquisas que não foram feitas.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: 1400, temperature: 0.45,
    });
    const brief = generated?.response;
    if (typeof brief !== 'string' || !brief.trim()) return json({ success: false, error: 'A IA não retornou um briefing. Tente novamente.' }, 502);
    return json({ success: true, brief: brief.trim(), model });
  } catch {
    return json({ success: false, error: 'Falha ao gerar briefing. Verifique o Workers AI e tente novamente.' }, 502);
  }
};
