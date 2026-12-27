import type { APIRoute } from 'astro';
import { createSession } from '../../../lib/auth';

export const prerender = false;
const COOKIE_NAME = 'admin_session';
const EXPIRES_SEC = 7 * 24 * 60 * 60;
const WINDOW_SEC = 15 * 60;
const MAX_ATTEMPTS = 10;

async function hashIp(value: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
}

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

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
});

export const POST: APIRoute = async ({ request, locals }) => {
    try {
        const env = ((locals as any).cloudflareEnv ?? {});
        if (!env.ADMIN_PASSWORD || !env.ADMIN_SESSION_SECRET || new TextEncoder().encode(env.ADMIN_SESSION_SECRET).byteLength < 32 || !env.DB) return json({ error: 'Login indisponível: configure ADMIN_PASSWORD, ADMIN_SESSION_SECRET e D1.' }, 503);

        const raw = await readBodyLimited(request, 2048);
        if (raw === null) return json({ error: 'Requisição muito grande.' }, 413);
        let payload: any;
        try { payload = JSON.parse(raw); } catch { return json({ error: 'Corpo JSON inválido.' }, 400); }
        if (typeof payload?.password !== 'string' || payload.password.length < 1 || payload.password.length > 1024) {
            return json({ error: 'Senha inválida.' }, 400);
        }

        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const ipHash = await hashIp(ip);
        const now = Math.floor(Date.now() / 1000);
        // Remove hashed-IP counters older than 24 hours; the migration indexes this timestamp.
        await env.DB.prepare('DELETE FROM admin_login_attempts WHERE window_started_at < ?').bind(now - 86400).run();
        const attempt = await env.DB.prepare(`
            INSERT INTO admin_login_attempts (ip_hash, window_started_at, attempt_count)
            VALUES (?, ?, 1)
            ON CONFLICT(ip_hash) DO UPDATE SET
              attempt_count = CASE
                WHEN ? - window_started_at >= ? THEN 1
                ELSE attempt_count + 1
              END,
              window_started_at = CASE
                WHEN ? - window_started_at >= ? THEN ?
                ELSE window_started_at
              END
            RETURNING attempt_count, window_started_at
        `).bind(ipHash, now, now, WINDOW_SEC, now, WINDOW_SEC, now).first();

        if (!attempt || Number(attempt.attempt_count) > MAX_ATTEMPTS) {
            return json({ error: 'Muitas tentativas. Aguarde 15 minutos antes de tentar novamente.' }, 429);
        }

        const session = await createSession(payload.password, env.ADMIN_PASSWORD, env.ADMIN_SESSION_SECRET);
        if (!session) return json({ error: 'Senha incorreta.' }, 401);

        await env.DB.prepare('DELETE FROM admin_login_attempts WHERE ip_hash = ?').bind(ipHash).run();
        const cookieValue = `${COOKIE_NAME}=${encodeURIComponent(session)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${EXPIRES_SEC}`;
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': cookieValue }
        });
    } catch {
        return json({ error: 'Não foi possível autenticar.' }, 400);
    }
};
