import { defineMiddleware } from 'astro:middleware';
import { env as cloudflareEnv } from 'cloudflare:workers';
import { validateSession, COOKIE_NAME_EXPORT as COOKIE_NAME } from './lib/auth';

type RuntimeEnv = {
    ADMIN_PASSWORD?: string;
    ADMIN_SESSION_SECRET?: string;
    DB?: D1Database;
};

async function getRedirects(db?: D1Database): Promise<Array<{from_path:string;to_url:string;status_code:number;enabled:number}>> {
    if (!db) return [];
    try {
        const result = await db.prepare(
            'SELECT from_path, to_url, status_code, enabled FROM redirects WHERE enabled = 1'
        ).all<{from_path:string;to_url:string;status_code:number;enabled:number}>();
        return result.results ?? [];
    } catch {
        // A migration must be applied before redirect records are used.
        return [];
    }
}

export const onRequest = defineMiddleware(async (context, next) => {
    (context.locals as any).cloudflareEnv = cloudflareEnv;
    const { pathname } = context.url;
    const legacySearch = pathname.match(/^\/search\/([^/]+)\/?$/);
    if (legacySearch) {
        try {
            const term = decodeURIComponent(legacySearch[1]);
            return context.rewrite(`/search?q=${encodeURIComponent(term)}`);
        } catch {
            return new Response('Busca inválida.', { status: 400 });
        }
    }
    const env = cloudflareEnv as unknown as RuntimeEnv;

    if (!pathname.startsWith('/admin') && !pathname.startsWith('/api/')) {
        const redirects = await getRedirects(env.DB);
        const normPath = pathname.replace(/\/+$/, '') || '/';
        const match = redirects.find(r => {
            const from = r.from_path.replace(/\/+$/, '') || '/';
            return from === normPath;
        });
        if (match) return context.redirect(match.to_url, match.status_code || 301);
    }

    if (!pathname.startsWith('/admin') && !pathname.startsWith('/api/admin')) return next();

    // Bloqueia requisições de escrita cross-origin no painel/API administrativa.
    // Browsers enviam Origin em POST/PUT/PATCH/DELETE; comparar com a origem
    // calculada pelo próprio Worker evita confiar em Host/X-Forwarded-Host.
    if (pathname.startsWith('/api/admin') && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(context.request.method.toUpperCase())) {
        const origin = context.request.headers.get('origin');
        if (!origin || origin !== context.url.origin) {
            return new Response(JSON.stringify({ error: 'Origem da requisição não autorizada.' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
            });
        }
    }

    if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET || new TextEncoder().encode(env.ADMIN_SESSION_SECRET).byteLength < 32) {
        if (pathname === '/admin' || pathname.startsWith('/admin/')) {
            return new Response('Admin indisponível: configure ADMIN_PASSWORD e ADMIN_SESSION_SECRET no Cloudflare Worker.', {
                status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
        }
        return new Response(JSON.stringify({ error: 'Credenciais administrativas não configuradas.' }), {
            status: 503, headers: { 'Content-Type': 'application/json' }
        });
    }

    if (pathname === '/admin/login' || pathname === '/api/admin/login' || pathname === '/api/admin/logout') return next();

    const cookieHeader = context.request.headers.get('cookie') || '';
    const cookies = Object.fromEntries(cookieHeader.split(';').map(c => {
        const [k, ...v] = c.trim().split('=');
        try { return [k, decodeURIComponent(v.join('='))]; } catch { return [k, '']; }
    }));
    const valid = await validateSession(cookies[COOKIE_NAME], env.ADMIN_SESSION_SECRET);

    if (!valid) {
        if (pathname.startsWith('/api/admin/')) {
            return new Response(JSON.stringify({ error: 'Não autorizado. Faça login.' }), {
                status: 401, headers: { 'Content-Type': 'application/json' }
            });
        }
        return context.redirect('/admin/login');
    }
    return next();
});
