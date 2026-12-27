import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { generatePostContent, resolveOutlines } from '../../../../../plugins/ai-generator/generate';
import { consumeAiGenerationSlot } from '../../../../../lib/aiGenerationLimit';

export const prerender = false;

const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const MAX_TITLE_LENGTH = 180;
const MAX_OUTLINES = 12;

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
            if (total > maxBytes) {
                await reader.cancel();
                return null;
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



export const POST: APIRoute = async ({ request, locals }) => {
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });

    try {
        const env = ((locals as any).cloudflareEnv ?? {});
        const cookieHeader = request.headers.get('cookie') || '';
        const session = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith('admin_session='))
            ?.slice('admin_session='.length);
        let sessionValue = '';
        try { sessionValue = session ? decodeURIComponent(session) : ''; } catch { return json({ success: false, error: 'Sessão inválida.' }, 401); }

        if (!await validateSession(sessionValue, env.ADMIN_SESSION_SECRET)) {
            return json({ success: false, error: 'Não autorizado.' }, 401);
        }
        if (!env.AI) return json({ success: false, error: 'Binding Workers AI não configurado neste Worker.' }, 503);
        if (!env.DB) return json({ success: false, error: 'Binding D1 indisponível para controle de uso da IA.' }, 503);

        const origin = request.headers.get('origin');
        if (origin && origin !== new URL(request.url).origin) {
            return json({ success: false, error: 'Origem da solicitação inválida.' }, 403);
        }
        const rawBody = await readBodyLimited(request, 64 * 1024);
        if (rawBody === null) return json({ success: false, error: 'Solicitação muito grande.' }, 413);

        let body: Record<string, any>;
        try {
            body = JSON.parse(rawBody) as Record<string, any>;
        } catch {
            return json({ success: false, error: 'Corpo JSON inválido.' }, 400);
        }
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
        if (keyword.length > 100) return json({ success: false, error: 'A palavra-chave deve ter até 100 caracteres.' }, 400);
        if (!title || title.length > MAX_TITLE_LENGTH) {
            return json({ success: false, error: 'Informe um título com até 180 caracteres.' }, 400);
        }

        const postType = body.postType === 'commercial' ? 'commercial' : 'informational';
        if (postType === 'commercial' && !['guia-melhores', 'spr'].includes(body.commercialSubType)) {
            return json({ success: false, error: 'Subtipo comercial inválido.' }, 400);
        }
        const commercialSubType = body.commercialSubType as 'guia-melhores' | 'spr' | undefined;
        if (typeof body.slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug.trim()) || body.slug.length > 180) {
            return json({ success: false, error: 'Informe um slug válido.' }, 400);
        }
        if (typeof body.author !== 'string' || !body.author.trim() || body.author.length > 120 ||
            typeof body.category !== 'string' || !body.category.trim() || body.category.length > 120) {
            return json({ success: false, error: 'Autor e categoria são obrigatórios.' }, 400);
        }

        const outlines = resolveOutlines({ ...body, postType });
        if (!outlines?.length || outlines.length > MAX_OUTLINES) {
            return json({ success: false, error: 'Informe de 1 a 12 tópicos para o artigo.' }, 400);
        }
        if (outlines.some(item => item.text.length > 180)) {
            return json({ success: false, error: 'Cada tópico deve ter no máximo 180 caracteres.' }, 400);
        }

        // Limite compartilhado e atômico para proteger a franquia/cota de IA.
        // A tentativa é contabilizada mesmo se o provedor falhar, evitando retries ilimitados.
        const usage = await consumeAiGenerationSlot(env.DB);
        if (!usage.allowed) {
            return json({
                success: false,
                error: 'Limite de geração atingido: são permitidos até 3 rascunhos por hora. Tente novamente após a renovação da janela.',
                code: 'AI_GENERATION_RATE_LIMITED',
                limit: usage.limit,
            }, 429);
        }

        const model = typeof env.AI_TEXT_MODEL === 'string' && env.AI_TEXT_MODEL.trim()
            ? env.AI_TEXT_MODEL.trim()
            : DEFAULT_MODEL;
        let modelFailure = '';
        const callModel = async (prompt: string): Promise<string> => {
            try {
            const result = await env.AI.run(model, {
                messages: [
                    { role: 'system', content: 'Você é um redator profissional em português do Brasil. Escreva conteúdo original, útil, claro e bem estruturado. Não invente estatísticas, estudos, fontes ou fatos. Use Markdown.' },
                    { role: 'user', content: prompt },
                ],
                max_tokens: 1800,
                temperature: 0.65,
            });
            const response = result?.response;
            if (typeof response !== 'string' || !response.trim()) throw new Error('O modelo não retornou conteúdo.');
            return response.trim();
            } catch (error) {
                modelFailure = error instanceof Error ? error.message : 'Falha na chamada ao modelo.';
                throw error;
            }
        };

        const content = await generatePostContent(
            keyword && !title.toLocaleLowerCase('pt-BR').includes(keyword.toLocaleLowerCase('pt-BR'))
                ? `${title} (palavra-chave principal: ${keyword})`
                : title,
            outlines,
            postType,
            postType === 'commercial' ? commercialSubType : undefined,
            callModel,
            () => undefined,
        );

        if (modelFailure) {
            return json({ success: false, error: 'A geração foi interrompida porque o modelo de IA falhou. Nenhum artigo foi salvo ou publicado. Tente novamente mais tarde.' }, 502);
        }
        if (!content.trim() || content.includes('Configure a API Key em /admin/ai')) {
            return json({ success: false, error: 'A IA não conseguiu concluir o rascunho. Tente novamente.' }, 502);
        }

        return json({ success: true, title, slug: typeof body.slug === 'string' ? body.slug.trim() : '', author: typeof body.author === 'string' ? body.author.trim() : '', category: typeof body.category === 'string' ? body.category.trim() : '', content, model, status: 'draft' });
    } catch (error) {
        return json({ success: false, error: 'Não foi possível gerar o rascunho. Verifique a configuração e tente novamente.' }, 502);
    }
};
