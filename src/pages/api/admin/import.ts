import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const slugOk = (s: any) => typeof s === 'string' && s.length <= 180 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
const MAX_REQUEST_BYTES = 26 * 1024 * 1024;
async function boundedMultipartRequest(request: Request): Promise<Request | null> {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  return new Request(request.url, { method: request.method, headers, body: new Blob(chunks) });
}
const imageTypes: Record<string, { mime: string; ext: string }> = {
  jpg: { mime: 'image/jpeg', ext: 'jpg' }, jpeg: { mime: 'image/jpeg', ext: 'jpg' },
  png: { mime: 'image/png', ext: 'png' }, webp: { mime: 'image/webp', ext: 'webp' },
  gif: { mime: 'image/gif', ext: 'gif' }, avif: { mime: 'image/avif', ext: 'avif' },
};
function validImage(bytes: Uint8Array, mime: string) {
  const sig = String.fromCharCode(...bytes.slice(0, 12));
  if (mime === 'image/jpeg') return bytes[0] === 255 && bytes[1] === 216;
  if (mime === 'image/png') return sig.startsWith('\x89PNG');
  if (mime === 'image/gif') return sig.startsWith('GIF8');
  if (mime === 'image/webp') return sig.startsWith('RIFF') && sig.slice(8, 12) === 'WEBP';
  if (mime === 'image/avif') return sig.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(sig.slice(8, 12));
  return false;
}
function validPost(p: any) {
  if (!p || typeof p !== 'object' || !slugOk(p.slug) || typeof p.title !== 'string' ||
      !p.title.trim() || p.title.length > 240 || typeof p.content !== 'string' ||
      !p.content.trim() || p.content.length > 500000) return false;
  const date = new Date(p.pubDate);
  const updatedDate = p.updatedDate === undefined || p.updatedDate === null || p.updatedDate === '' ? null : new Date(p.updatedDate);
  return Number.isFinite(date.getTime()) && (!updatedDate || Number.isFinite(updatedDate.getTime())) &&
    (p.description === undefined || (typeof p.description === 'string' && p.description.length <= 2000)) &&
    (p.heroImage === undefined || (typeof p.heroImage === 'string' && p.heroImage.length <= 2048)) &&
    (p.category === undefined || (typeof p.category === 'string' && p.category.length <= 160)) &&
    (p.author === undefined || (typeof p.author === 'string' && p.author.length <= 160)) &&
    (p.draft === undefined || typeof p.draft === 'boolean') &&
    (p.metadata === undefined || (p.metadata && typeof p.metadata === 'object' && !Array.isArray(p.metadata)));
}
export const POST: APIRoute = async ({ locals, request }) => {
  const env = (locals as any).runtime?.env ?? {};
  const db = env.DB, media = env.MEDIA;
  if (!db || !media) return json({ error: 'Bindings D1 e R2 são necessários para importar o backup.' }, 503);
  try {
    const limitedRequest = await boundedMultipartRequest(request);
    if (!limitedRequest) return json({ error: 'A requisição excede o limite de 26 MB ou está vazia.' }, 413);
    const form = await limitedRequest.formData();
    const file = form.get('file');
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.zip')) return json({ error: 'Selecione um arquivo ZIP.' }, 400);
    if (file.size <= 0 || file.size > 25 * 1024 * 1024) return json({ error: 'O arquivo ZIP deve ter até 25 MB.' }, 413);
    const mode = String(form.get('mode') || 'preview');
    const conflict = String(form.get('conflict') || 'skip') === 'overwrite' ? 'overwrite' : 'skip';
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const manifestFile = zip.file('manifest.json');
    if (!manifestFile) return json({ error: 'Backup inválido: manifest.json não encontrado.' }, 400);
    const manifestSize = Number((manifestFile as any)._data?.uncompressedSize || 0);
    if (manifestSize <= 0 || manifestSize > 50 * 1024 * 1024) return json({ error: 'O conteúdo do manifesto excede 50 MB.' }, 413);
    const manifest = JSON.parse(await manifestFile.async('string'));
    if (manifest?.version !== 2 || !Array.isArray(manifest.posts) || manifest.posts.length > 1000 ||
        !manifest.posts.every(validPost) || new Set(manifest.posts.map((post: any) => post.slug)).size !== manifest.posts.length) {
      return json({ error: 'Formato de backup não suportado, artigos inválidos ou slugs duplicados.' }, 400);
    }

    const archiveFiles = Object.values(zip.files).filter((entry: any) => !entry.dir);
    if (archiveFiles.some((entry: any) => entry.name !== 'manifest.json' && !entry.name.startsWith('media/'))) {
      return json({ error: 'O backup contém arquivos fora das pastas permitidas.' }, 400);
    }
    const entries = archiveFiles.filter((entry: any) => entry.name.startsWith('media/'));
    if (entries.length > 1000) return json({ error: 'O backup contém imagens demais.' }, 413);
    const imageItems: Array<{ name: string; key: string; size: number; mime: string; bytes: Uint8Array }> = [];
    const postBytes = manifest.posts.reduce((sum: number, post: any) => sum + post.content.length * 4, 0);
    if (postBytes > 20 * 1024 * 1024) return json({ error: 'O conteúdo dos artigos excede 20 MB.' }, 413);
    let totalSize = postBytes;
    for (const entry of entries as any[]) {
      const key = entry.name.slice('media/'.length);
      const parts = key.split('/');
      if (!key || key.startsWith('/') || parts.some((part: string) => !part || part === '.' || part === '..' || part.includes('\\'))) {
        return json({ error: 'O backup contém um caminho de mídia inválido.' }, 400);
      }
      const folder = parts[0];
      if (!['blog', 'images', 'products', 'avatars', 'site'].includes(folder) ||
          parts.some((part: string) => !/^[a-zA-Z0-9._-]+$/.test(part))) {
        return json({ error: 'O backup contém um caminho de mídia não permitido.' }, 400);
      }
      const ext = key.split('.').pop()?.toLowerCase() || '';
      const type = imageTypes[ext];
      if (!type) return json({ error: 'Formato de imagem não permitido no backup.' }, 415);
      const size = Number(entry._data?.uncompressedSize || 0);
      if (size <= 0 || size > 8 * 1024 * 1024) return json({ error: 'Uma imagem do backup excede 8 MB.' }, 413);
      totalSize += size;
      if (totalSize > 50 * 1024 * 1024) return json({ error: 'O conteúdo descompactado excede 50 MB.' }, 413);
      const bytes = await entry.async('uint8array');
      if (!validImage(bytes, type.mime)) return json({ error: 'Uma imagem do backup tem conteúdo inválido.' }, 415);
      imageItems.push({ name: key, key, size: bytes.byteLength, mime: type.mime, bytes });
    }
    const postItems = await Promise.all(manifest.posts.map(async (post: any) => {
      const existing = await db.prepare('SELECT slug FROM blog_posts WHERE slug=?').bind(post.slug).first();
      return { name: post.slug, size: new TextEncoder().encode(post.content).byteLength, exists: !!existing, post };
    }));
    const imagePreviews = await Promise.all(imageItems.map(async image => ({
      name: image.name, size: image.size, exists: !!(await media.head(image.key)),
    })));
    if (mode !== 'apply') return json({
      manifest: { version: 2, exportedAt: manifest.exportedAt || null },
      posts: postItems.map(({ name, size, exists }) => ({ name, size, exists })),
      images: imagePreviews,
      total_size: totalSize + postItems.reduce((sum, item) => sum + item.size, 0),
    });

    const postsResult = [], imagesResult = [];
    for (const image of imageItems) {
      const exists = !!(await media.head(image.key));
      if (exists && conflict === 'skip') { imagesResult.push({ name: image.name, size: image.size, exists, status: 'skipped' }); continue; }
      await media.put(image.key, image.bytes, { httpMetadata: { contentType: image.mime, cacheControl: 'public, max-age=31536000, immutable' } });
      imagesResult.push({ name: image.name, size: image.size, exists, status: exists ? 'overwritten' : 'created' });
    }
    const postStatements = [];
    for (const item of postItems) {
      if (item.exists && conflict === 'skip') {
        postsResult.push({ name: item.name, size: item.size, exists: true, status: 'skipped' });
        continue;
      }
      const p = item.post;
      const date = new Date(p.pubDate).toISOString();
      const updatedDate = p.updatedDate ? new Date(p.updatedDate).toISOString() : null;
      postStatements.push(db.prepare(
        "INSERT INTO blog_posts(slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(slug) DO UPDATE SET title=excluded.title,description=excluded.description,pub_date=excluded.pub_date,updated_date=excluded.updated_date,hero_image=excluded.hero_image,category=excluded.category,author=excluded.author,draft=excluded.draft,content_html=excluded.content_html,metadata_json=excluded.metadata_json,updated_at=excluded.updated_at"
      ).bind(p.slug,p.title.trim(),String(p.description||''),date,updatedDate,String(p.heroImage||''),String(p.category||''),String(p.author||''),p.draft===true?1:0,p.content,JSON.stringify(p.metadata||{})));
      postsResult.push({ name: item.name, size: item.size, exists: item.exists, status: item.exists ? 'overwritten' : 'created' });
    }
    // D1 batch executa as alterações de artigos em uma única transação.
    if (postStatements.length) await db.batch(postStatements);
    return json({
      manifest: { version: 2, exportedAt: manifest.exportedAt || null, applied: true },
      posts: postsResult, images: imagesResult,
      total_size: totalSize + postItems.reduce((sum, item) => sum + item.size, 0),
      applied: true,
    });
  } catch {
    return json({ error: 'Não foi possível processar o backup ZIP. Verifique o arquivo e tente novamente.' }, 400);
  }
};
