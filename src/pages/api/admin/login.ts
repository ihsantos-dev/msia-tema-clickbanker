import type { APIRoute } from 'astro';
import { createSession } from '../../../lib/auth';

export const prerender = false;
const COOKIE_NAME = 'admin_session';
const EXPIRES_SEC = 7 * 24 * 60 * 60;

export const POST: APIRoute = async ({ request, locals }) => {
    try {
        const { password } = await request.json();
        if (!password) return new Response(JSON.stringify({ error: 'Senha obrigatória.' }), { status: 400 });
        const env = (locals as any).runtime?.env ?? {};
        const session = await createSession(password, env.ADMIN_SECRET);
        if (!session) return new Response(JSON.stringify({ error: 'Senha incorreta ou ADMIN_SECRET não configurado.' }), { status: 401 });
        const cookieValue = `${COOKIE_NAME}=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${EXPIRES_SEC}`;
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': cookieValue }
        });
    } catch {
        return new Response(JSON.stringify({ error: 'Não foi possível autenticar.' }), { status: 500 });
    }
};
