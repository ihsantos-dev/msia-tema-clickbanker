/**
 * Auth por senha HMAC-SHA256 usando Web Crypto e secret fornecido pelo Worker.
 */
const COOKIE_NAME = 'admin_session';
const EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;

async function hmac(secret: string, data: string): Promise<string> {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
    return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(password: string, secret?: string): Promise<string | null> {
    if (!secret || password !== secret) return null;
    const expires = Date.now() + EXPIRES_MS;
    const payload = String(expires);
    return `${payload}.${await hmac(secret, payload)}`;
}

export async function validateSession(cookieValue: string | undefined, secret?: string): Promise<boolean> {
    if (!cookieValue || !secret) return false;
    const parts = cookieValue.split('.');
    if (parts.length !== 2) return false;
    const [expStr, sig] = parts;
    const expires = Number(expStr);
    if (!Number.isSafeInteger(expires) || Date.now() > expires) return false;
    const expected = await hmac(secret, expStr);
    if (expected.length !== sig.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
    return diff === 0;
}

export const COOKIE_NAME_EXPORT = COOKIE_NAME;
