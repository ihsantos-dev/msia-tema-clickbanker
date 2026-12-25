/**
 * Sessões administrativas assinadas com HMAC-SHA256 usando Web Crypto.
 * A senha de login e a chave de assinatura são credenciais independentes.
 */
const COOKIE_NAME = 'admin_session';
const EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SESSION_SECRET_BYTES = 32;

function hasStrongSessionSecret(secret?: string): secret is string {
    return typeof secret === 'string' && new TextEncoder().encode(secret).byteLength >= MIN_SESSION_SECRET_BYTES;
}

function constantTimeEqual(a: string, b: string): boolean {
    const left = new TextEncoder().encode(a);
    const right = new TextEncoder().encode(b);
    if (left.length !== right.length) return false;
    let diff = 0;
    for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
    return diff === 0;
}

async function hmac(secret: string, data: string): Promise<string> {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(password: string, adminPassword?: string, sessionSecret?: string): Promise<string | null> {
    if (typeof adminPassword !== 'string' || !hasStrongSessionSecret(sessionSecret) || !constantTimeEqual(password, adminPassword)) return null;
    const expires = Date.now() + EXPIRES_MS;
    const payload = String(expires);
    return `${payload}.${await hmac(sessionSecret, payload)}`;
}

export async function validateSession(cookieValue: string | undefined, sessionSecret?: string): Promise<boolean> {
    if (!cookieValue || !hasStrongSessionSecret(sessionSecret)) return false;
    const parts = cookieValue.split('.');
    if (parts.length !== 2) return false;
    const [expStr, sig] = parts;
    const expires = Number(expStr);
    if (!Number.isSafeInteger(expires) || Date.now() > expires) return false;
    const expected = await hmac(sessionSecret, expStr);
    return constantTimeEqual(expected, sig);
}

export const COOKIE_NAME_EXPORT = COOKIE_NAME;
