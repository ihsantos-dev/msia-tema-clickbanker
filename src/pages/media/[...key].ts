import type { APIRoute } from 'astro';

export const prerender = false;

type Env = { MEDIA?: R2Bucket };
const ALLOWED_FOLDERS = new Set(['blog', 'images', 'products', 'avatars', 'site']);
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

export const GET: APIRoute = async ({ locals, params }) => {
  const bucket = (((locals as any).runtime?.env ?? {}) as Env).MEDIA;
  if (!bucket) return new Response('Media storage unavailable.', { status: 503 });

  const key = params.key || '';
  const parts = key.split('/');
  if (!key || key.startsWith('/') || key.includes('\\') ||
      parts.some(part => !part || part === '.' || part === '..') ||
      !ALLOWED_FOLDERS.has(parts[0])) {
    return new Response('Not found.', { status: 404 });
  }

  try {
    const object = await bucket.get(key);
    if (!object) return new Response('Not found.', { status: 404 });

    const contentType = object.httpMetadata?.contentType?.toLowerCase() || '';
    if (!ALLOWED_TYPES.has(contentType)) {
      return new Response('Unsupported media type.', { status: 415 });
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('Content-Type', contentType);
    headers.set('ETag', object.httpEtag);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
    return new Response(object.body, { headers });
  } catch {
    return new Response('Media unavailable.', { status: 503 });
  }
};
