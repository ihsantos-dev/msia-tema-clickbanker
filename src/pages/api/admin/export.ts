import type { APIRoute } from 'astro';
import JSZip from 'jszip';

export const prerender = false;

export const GET: APIRoute = async ({ locals, url }) => {
  const env = (locals as any).runtime?.env ?? {};
  const db = env.DB;
  const media = env.MEDIA;
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  if (!db || !media) return json({ error: 'Bindings D1 e R2 são necessários para exportar o backup completo.' }, 503);

  try {
    const rows = await db.prepare(
      'SELECT slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json FROM blog_posts ORDER BY pub_date DESC LIMIT 1001'
    ).all();
    if ((rows.results ?? []).length > 1000) return json({ error: 'O backup suporta até 1.000 artigos por arquivo. Reduza o conjunto antes de exportar.' }, 413);
    const posts = (rows.results ?? []).map((row: any) => ({
      slug: row.slug, title: row.title, description: row.description, pubDate: row.pub_date,
      updatedDate: row.updated_date, heroImage: row.hero_image, category: row.category,
      author: row.author, draft: row.draft === 1, content: row.content_html,
      metadata: JSON.parse(row.metadata_json || '{}'),
    }));
    const postBytes = posts.reduce((sum: number, post: any) => sum + post.content.length * 4, 0);
    if (postBytes > 20 * 1024 * 1024) return json({ error: 'O conteúdo dos artigos excede 20 MB; reduza o volume antes de exportar.' }, 413);
    const keys = new Set<string>();
    const imagePattern = /(?:https?:\/\/[^"'\s)]+)?\/media\/([a-zA-Z0-9._/-]+)/g;
    for (const post of posts) {
      const source = [post.heroImage, post.content].join('\n');
      for (const match of source.matchAll(imagePattern)) {
        const key = String(match[1]).split(/[?#"'\s)]/)[0].replace(/^\/+|\/+$/g, '');
        const parts = key.split('/');
        if (key && ['blog', 'images', 'products', 'avatars', 'site'].includes(parts[0]) && !parts.some((part: string) => !part || part === '.' || part === '..' || part.includes('\\'))) keys.add(key);
      }
    }
    if (keys.size > 1000) return json({ error: 'O backup referencia mais de 1.000 imagens. Reduza o conjunto antes de exportar.' }, 413);
    const zip = new JSZip();
    zip.file('manifest.json', JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), posts }, null, 2));
    let imageCount = 0;
    let imageBytes = 0;
    if (media) {
      for (const key of [...keys].slice(0, 1000)) {
        const object = await media.get(key);
        if (!object) return json({ error: 'Uma imagem referenciada não foi encontrada no R2. O backup foi cancelado para evitar perda de arquivos.' }, 409);
        const bytes = await object.arrayBuffer();
        if (bytes.byteLength > 8 * 1024 * 1024) return json({ error: 'Uma imagem referenciada excede 8 MB e não pode ser incluída no backup.' }, 413);
        imageBytes += bytes.byteLength;
        if (imageBytes > 30 * 1024 * 1024) return json({ error: 'As imagens referenciadas excedem 30 MB; exporte um conjunto menor de artigos.' }, 413);
        zip.file(`media/${key}`, bytes);
        imageCount++;
      }
    }
    const archive = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 5 } });
    const site = (url.searchParams.get('site') || 'clickbanker').toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 40) || 'clickbanker';
    return new Response(archive, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${site}-backup.zip"`,
        'Content-Length': String(archive.byteLength),
        'X-Posts-Count': String(posts.length),
        'X-Images-Count': String(imageCount),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return json({ error: 'Não foi possível gerar o backup de artigos e imagens.' }, 500);
  }
};
