import type { APIRoute } from 'astro';
import { validateSession } from '../../../../../lib/auth';
import { readData } from '../../../../../lib/readData';
import { sanitizeHtml } from '../../../../../lib/sanitizeHtml';

export const prerender = false;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const slugify = (value: string) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180);
async function readSetting(db: any, key: string, fallback: any) {
  const row = await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key=?').bind(key).first();
  if (row?.setting_json) {
    try { return JSON.parse(row.setting_json); } catch {}
  }
  return fallback;
}
async function saveSetting(db: any, key: string, value: any) {
  await db.prepare("INSERT INTO app_settings(setting_key,setting_json) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json")
    .bind(key, JSON.stringify(value)).run();
}
function safeExternalUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
        (url.port && !['80', '443'].includes(url.port))) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') ||
        host.endsWith('.internal') || host.startsWith('[') || host.includes(':') ||
        /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
    return url;
  } catch { return null; }
}
async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError('payload-too-large');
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
        throw new RangeError('payload-too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}
const imageTypes: Record<string, { mime: string; ext: string }> = {
  'image/jpeg': { mime: 'image/jpeg', ext: 'jpg' },
  'image/png': { mime: 'image/png', ext: 'png' },
  'image/webp': { mime: 'image/webp', ext: 'webp' },
  'image/gif': { mime: 'image/gif', ext: 'gif' },
  'image/avif': { mime: 'image/avif', ext: 'avif' },
};
function validImage(bytes: Uint8Array, mime: string) {
  const signature = String.fromCharCode(...bytes.slice(0, 12));
  if (mime === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216;
  if (mime === 'image/png') return signature.startsWith('\x89PNG');
  if (mime === 'image/gif') return signature.startsWith('GIF8');
  if (mime === 'image/webp') return signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP';
  if (mime === 'image/avif') return signature.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(signature.slice(8, 12));
  return false;
}
async function importImage(urlText: string, bucket: R2Bucket, imported: Map<string, string>, budget: { bytes: number }) {
  if (imported.has(urlText)) return imported.get(urlText)!;
  const url = safeExternalUrl(urlText);
  if (!url) return '';
  try {
    const response = await fetch(url.toString(), {
      redirect: 'manual',
      headers: { 'User-Agent': 'ClickBanker-WordPress-Importer/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || response.status >= 300) return '';
    const type = imageTypes[(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    if (!type) return '';
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared <= 0 || declared > 8 * 1024 * 1024 || budget.bytes + declared > 30 * 1024 * 1024) return '';
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 8 * 1024 * 1024 || budget.bytes + size > 30 * 1024 * 1024) {
        await reader.cancel();
        return '';
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (!bytes.length || !validImage(bytes, type.mime)) return '';
    budget.bytes += bytes.length;
    const key = `blog/wordpress/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${type.ext}`;
    await bucket.put(key, bytes, { httpMetadata: { contentType: type.mime, cacheControl: 'public, max-age=31536000, immutable' } });
    const publicUrl = `/media/${key}`;
    imported.set(urlText, publicUrl);
    return publicUrl;
  } catch { return ''; }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = (locals as any).runtime?.env ?? {};
  const cookie = request.headers.get('cookie')?.split(';').map(v => v.trim())
    .find(v => v.startsWith('admin_session='))?.slice('admin_session='.length);
  if (!await validateSession(cookie, env.ADMIN_SESSION_SECRET)) return json({ error: 'Não autorizado.' }, 401);
  if (!env.DB || !env.MEDIA) return json({ error: 'Bindings D1 e R2 não configurados.' }, 503);

  try {
    let raw: string;
    try {
      raw = await readBoundedText(request, 6 * 1024 * 1024);
    } catch {
      return json({ error: 'Lote de importação excede 6 MB.' }, 413);
    }
    const data = JSON.parse(raw);
    if (!Array.isArray(data.posts) || data.posts.length > 10 ||
        !Array.isArray(data.categories) || data.categories.length > 300 ||
        !Array.isArray(data.authors) || data.authors.length > 300) return json({ error: 'Lote WordPress inválido.' }, 400);

    const result = {
      success: true,
      posts: { imported: 0, skipped: 0, errors: [] as string[], imagesImported: 0 },
      authors: { imported: 0, skipped: 0 },
      categories: { imported: 0, skipped: 0 },
      errors: [] as string[],
    };

    const categoriesValue = await readSetting(env.DB, 'categories', readData('categories.json', []));
    const authorsValue = await readSetting(env.DB, 'authors', readData('authors.json', []));
    const categories = Array.isArray(categoriesValue) ? [...categoriesValue] : [];
    const authors = Array.isArray(authorsValue) ? [...authorsValue] : [];
    const categoryNames = new Set((Array.isArray(categories) ? categories : []).map((item: any) => String(item.name || '').toLowerCase()));
    const categorySlugs = new Set((Array.isArray(categories) ? categories : []).map((item: any) => String(item.slug || '')));
    for (const rawName of data.categories) {
      const name = String(rawName || '').trim().slice(0, 120);
      const slug = slugify(name);
      if (!name || !slug || categoryNames.has(name.toLowerCase()) || categorySlugs.has(slug)) {
        result.categories.skipped++;
        continue;
      }
      categories.push({ name, slug, description: '' });
      categoryNames.add(name.toLowerCase());
      categorySlugs.add(slug);
      result.categories.imported++;
    }
    const authorIds = new Set((Array.isArray(authors) ? authors : []).map((item: any) => String(item.id || '')));
    const authorNames = new Set((Array.isArray(authors) ? authors : []).map((item: any) => String(item.name || '').toLowerCase()));
    const authorLookup = new Map<string, string>();
    for (const incoming of data.authors) {
      const name = String(incoming?.displayName || incoming?.login || '').trim().slice(0, 160);
      const id = slugify(String(incoming?.login || name));
      const existingAuthor = authors.find((item: any) =>
        String(item.id || '') === id || String(item.name || '').toLowerCase() === name.toLowerCase()
      );
      if (existingAuthor) {
        if (name && id) authorLookup.set(String(incoming?.login || name), String(existingAuthor.id || id));
        result.authors.skipped++;
        continue;
      }
      if (!name || !id || authorIds.has(id) || authorNames.has(name.toLowerCase())) {
        result.authors.skipped++;
        continue;
      }
      authors.push({ id, name, role: 'Autor', avatar: '', bio: '', social: { twitter: '', instagram: '', linkedin: '', website: '' } });
      authorIds.add(id);
      authorNames.add(name.toLowerCase());
      authorLookup.set(String(incoming?.login || name), id);
      result.authors.imported++;
    }
    if (result.categories.imported) await saveSetting(env.DB, 'categories', categories);
    if (result.authors.imported) await saveSetting(env.DB, 'authors', authors);

    const imageMap = new Map<string, string>();
    const imageBudget = { bytes: 0 };
    const requestedImages = new Set<string>();
    for (const post of data.posts) {
      if (typeof post?.thumbnailUrl === 'string' && post.thumbnailUrl) requestedImages.add(post.thumbnailUrl);
      if (Array.isArray(post?.imageUrls)) for (const url of post.imageUrls) if (typeof url === 'string' && url) requestedImages.add(url);
    }
    const imageUrls = [...requestedImages].slice(0, 4);
    for (const imageUrl of imageUrls) {
      const importedUrl = await importImage(imageUrl, env.MEDIA, imageMap, imageBudget);
      if (importedUrl) result.posts.imagesImported++;
    }

    for (const post of data.posts) {
      try {
        const title = String(post?.title || '').trim().slice(0, 240);
        const slug = slugify(String(post?.slug || title));
        const contentRaw = String(post?.content || '');
        if (!title || !slug || !contentRaw.trim() || contentRaw.length > 500000) throw new Error('Título, slug ou conteúdo inválido.');
        const existing = await env.DB.prepare('SELECT slug FROM blog_posts WHERE slug=?').bind(slug).first();
        if (existing) { result.posts.skipped++; continue; }
        const date = new Date(String(post.postDate || ''));
        const pubDate = Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
        const category = String(post.category || '').trim().slice(0, 160);
        const creator = String(post.creator || '').trim().slice(0, 160);
        const matchingAuthor = authors.find((item: any) => String(item.name || '').toLowerCase() === creator.toLowerCase() || String(item.id || '') === slugify(creator));
        const authorId = authorLookup.get(creator) || String(matchingAuthor?.id || slugify(creator));
        let content = contentRaw;
        for (const [originalUrl, localUrl] of imageMap) content = content.split(originalUrl).join(localUrl);
        for (const originalUrl of imageUrls) {
          if (!imageMap.has(originalUrl) && !safeExternalUrl(originalUrl)) content = content.split(originalUrl).join('');
        }
        content = await sanitizeHtml(content);
        const originalThumb = String(post.thumbnailUrl || '');
        const heroImage = imageMap.get(originalThumb) || (safeExternalUrl(originalThumb) ? originalThumb : '');
        await env.DB.prepare(
          'INSERT INTO blog_posts(slug,title,description,pub_date,hero_image,category,author,draft,content_html,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?)'
        ).bind(
          slug, title, String(post.excerpt || '').slice(0, 2000), pubDate, heroImage,
          category, authorId || creator, post.status === 'draft' ? 1 : 0, content,
          JSON.stringify({ source: 'wordpress', originalSlug: String(post.slug || '').slice(0, 180) }),
        ).run();
        result.posts.imported++;
      } catch (error: any) {
        const message = `${String(post?.title || 'Artigo')}: ${String(error?.message || 'falha ao importar').slice(0, 200)}`;
        result.posts.errors.push(message);
        result.errors.push(message);
        result.success = false;
      }
    }
    return json(result);
  } catch (error: any) {
    return json({ error: error?.message || 'Não foi possível importar o arquivo WordPress.' }, 400);
  }
};
