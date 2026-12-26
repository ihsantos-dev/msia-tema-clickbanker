import { env as cloudflareEnv } from 'cloudflare:workers';
/**
 * API Route: /api/admin/plugins/redirects
 *
 * Cloudflare D1 is the source of truth. The Worker middleware reads the same
 * redirects table, so changes take effect without a Vercel config commit.
 */
import type { APIRoute } from 'astro';
import { toPath } from '../../../../../lib/vercelJson';

export const prerender = false;

const MAX_BODY_BYTES = 1_000_000;
async function readJsonBody(request: Request): Promise<unknown> {
    const declared = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new RangeError('payload-too-large');
    if (!request.body) throw new Error('Corpo vazio.');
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
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    try { return JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw new Error('JSON inválido.'); }
}


type RuntimeEnv = { DB?: D1Database };

function getDb(locals: App.Locals): D1Database | null {
    return (cloudflareEnv as unknown as RuntimeEnv).DB ?? null;
}

function json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
        },
    });
}

function normalizeDestination(value: unknown): string {
    const raw = String(value ?? '').trim();
    if (!raw || raw.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(raw)) {
        throw new Error('Destino inválido.');
    }

    if (/^https?:\/\//i.test(raw)) {
        let url: URL;
        try {
            url = new URL(raw);
        } catch {
            throw new Error('URL externa inválida.');
        }
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
            throw new Error('A URL externa deve usar HTTP(S) e não pode conter credenciais.');
        }
        return url.toString();
    }

    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) {
        throw new Error('O destino deve ser um caminho interno ou uma URL HTTP(S) válida.');
    }

    const path = toPath(raw);
    if (!path.startsWith('/') || path.startsWith('//')) {
        throw new Error('O destino interno deve começar com uma única barra /.');
    }
    return path;
}

function normalizeAndValidate(input: unknown) {
    if (!Array.isArray(input)) throw new Error('Envie uma lista de redirecionamentos.');
    if (input.length > 500) throw new Error('O limite é de 500 redirecionamentos.');

    const seen = new Set<string>();

    return input.map((item: any) => {
        const fromRaw = String(item?.from ?? '').trim();
        if (!fromRaw || fromRaw.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(fromRaw)) {
            throw new Error('Origem inválida.');
        }
        if (/^https?:\/\//i.test(fromRaw) || /^[a-z][a-z0-9+.-]*:/i.test(fromRaw) || fromRaw.startsWith('//')) {
            throw new Error('A origem deve ser um caminho interno.');
        }

        const from = toPath(fromRaw);
        const to = normalizeDestination(item?.to);
        const status = Number(item?.type ?? 301);

        if (!from || !from.startsWith('/') || from.startsWith('//')) {
            throw new Error('A origem deve ser um caminho interno iniciado por /.');
        }
        if (![301, 302, 307, 308].includes(status)) {
            throw new Error('Código de redirecionamento inválido.');
        }
        if (seen.has(from)) throw new Error(`A origem "${from}" está duplicada.`);
        seen.add(from);

        return {
            from,
            to,
            status,
            enabled: item?.enabled !== false,
        };
    });
}

export const GET: APIRoute = async ({ locals }) => {
    const db = getDb(locals);
    if (!db) return json({ error: 'Binding D1 (DB) não configurado.' }, 503);

    try {
        const result = await db.prepare(
            'SELECT from_path, to_url, status_code, enabled FROM redirects ORDER BY from_path'
        ).all<{ from_path: string; to_url: string; status_code: number; enabled: number }>();

        const redirects = (result.results ?? []).map((row) => ({
            id: `d1-${encodeURIComponent(row.from_path)}`,
            from: row.from_path,
            to: row.to_url,
            type: row.status_code,
            enabled: row.enabled === 1,
        }));

        return json(redirects);
    } catch {
        return json({ error: 'Não foi possível consultar os redirecionamentos no D1.' }, 500);
    }
};

export const PUT: APIRoute = async ({ request, locals }) => {
    const db = getDb(locals);
    if (!db) return json({ error: 'Binding D1 (DB) não configurado.' }, 503);

    try {
        const body = await readJsonBody(request);
        const redirects = normalizeAndValidate(body);
        const statements = [
            db.prepare('DELETE FROM redirects'),
            ...redirects.map((item) => db.prepare(
                `INSERT INTO redirects (from_path, to_url, status_code, enabled, updated_at)
                 VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))`
            ).bind(item.from, item.to, item.status, item.enabled ? 1 : 0)),
        ];

        await db.batch(statements);
        return json({ success: true, count: redirects.length });
    } catch (err: any) {
        if (err instanceof RangeError) return json({ error: 'A lista de redirecionamentos excede 1 MB.' }, 413);
        return json({ error: err?.message || 'Não foi possível salvar os redirecionamentos.' }, 400);
    }
};
