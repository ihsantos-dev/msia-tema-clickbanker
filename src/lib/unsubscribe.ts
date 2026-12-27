/**
 * Signed, non-expiring opt-out tokens for newsletter recipients.
 * Tokens contain only the subscriber ID; the email address stays in D1.
 */
const TOKEN_PREFIX = 'clickbanker:unsubscribe:';

function validSecret(secret: unknown): secret is string {
  return typeof secret === 'string' && new TextEncoder().encode(secret).byteLength >= 32;
}

async function signature(id: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signed = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(`${TOKEN_PREFIX}${id}`),
  );
  return Array.from(new Uint8Array(signed), byte => byte.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

export async function createUnsubscribeToken(id: number, secret: string): Promise<string> {
  if (!Number.isSafeInteger(id) || id <= 0 || !validSecret(secret)) {
    throw new Error('Invalid unsubscribe token parameters.');
  }
  return `${id}.${await signature(id, secret)}`;
}

export async function verifyUnsubscribeToken(token: string, secret: string): Promise<number | null> {
  if (!validSecret(secret) || typeof token !== 'string' || token.length > 120) return null;
  const match = /^(\\d{1,12})\\.([a-f0-9]{64})$/.exec(token);
  if (!match) return null;
  const id = Number(match[1]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const expected = await signature(id, secret);
  return constantTimeEqual(expected, match[2]) ? id : null;
}
