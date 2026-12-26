import type { APIRoute } from 'astro';
export const prerender = false;
type Env = { DB?: D1Database };
const dbFrom = (locals: App.Locals) => (((locals as any).runtime?.env ?? {}) as Env).DB ?? null;
const json = (data: unknown, status=200) => new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const slugOk = (s:any) => typeof s==='string' && s.length<=180 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
function normalize(p:any) {
 if(!p || typeof p!=='object' || !slugOk(p.slug)) throw new Error('Slug inválido.');
 if(typeof p.title!=='string'||!p.title.trim()||typeof p.content!=='string'||!p.content.trim()||!p.pubDate) throw new Error('Título, data e conteúdo são obrigatórios.');
 if(p.title.length>240||p.content.length>500000) throw new Error('Artigo excede o limite permitido.');
 if(p.description!==undefined&&(typeof p.description!=='string'||p.description.length>2000))throw new Error('Descrição muito longa.');
 if(p.heroImage!==undefined&&(typeof p.heroImage!=='string'||p.heroImage.length>2048))throw new Error('Imagem de capa inválida.');
 if(p.category!==undefined&&(typeof p.category!=='string'||p.category.length>160))throw new Error('Categoria inválida.');
 if(p.author!==undefined&&(typeof p.author!=='string'||p.author.length>160))throw new Error('Autor inválido.');
 if(p.updatedDate!==undefined&&p.updatedDate!==null&&p.updatedDate!==''&&!Number.isFinite(new Date(p.updatedDate).getTime()))throw new Error('Data de atualização inválida.');
 if(p.metadata!==undefined&&(!p.metadata||typeof p.metadata!=='object'||Array.isArray(p.metadata)))throw new Error('Metadados inválidos.');
 const date=new Date(p.pubDate); if(!Number.isFinite(date.getTime())) throw new Error('Data inválida.');
 return {slug:p.slug,title:p.title.trim(),description:String(p.description||''),pubDate:date.toISOString(),updatedDate:p.updatedDate?new Date(p.updatedDate).toISOString():null,heroImage:String(p.heroImage||''),category:String(p.category||''),author:String(p.author||''),draft:p.draft===true,content:p.content,metadata:p.metadata&&typeof p.metadata==='object'&&!Array.isArray(p.metadata)?p.metadata:{}};
}
export const GET:APIRoute=async({locals,url})=>{
 const db=dbFrom(locals); if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);
 try {
  const q=url.searchParams.get('q')?.trim()||null, status=url.searchParams.get('status')||'all';
  const rows=await db.prepare("SELECT slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json,updated_at FROM blog_posts WHERE (? IS NULL OR title LIKE ? OR slug LIKE ?) AND (?='all' OR (?='draft' AND draft=1) OR (?='published' AND draft=0)) ORDER BY pub_date DESC LIMIT 500")
   .bind(q,q?`%${q}%`:null,q?`%${q}%`:null,status,status,status).all<any>();
  return json((rows.results||[]).map(r=>({slug:r.slug,title:r.title,description:r.description,pubDate:r.pub_date,updatedDate:r.updated_date,heroImage:r.hero_image,category:r.category,author:r.author,draft:r.draft===1,content:r.content_html,metadata:JSON.parse(r.metadata_json||'{}'),updatedAt:r.updated_at})));
 }catch{return json({error:'Não foi possível consultar os artigos no D1.'},500);}
};
export const POST:APIRoute=async({locals,request})=>{
 const db=dbFrom(locals);if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);
 try{
  const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>550000)return json({error:'Artigo muito grande.'},413);
  const p=normalize(JSON.parse(raw));
  await db.prepare('INSERT INTO blog_posts(slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
   .bind(p.slug,p.title,p.description,p.pubDate,p.updatedDate,p.heroImage,p.category,p.author,p.draft?1:0,p.content,JSON.stringify(p.metadata)).run();
  return json({success:true,slug:p.slug},201);
 }catch(e:any){const m=String(e?.message||'');return json({error:m.includes('UNIQUE')?'Já existe um artigo com este slug.':m||'Não foi possível criar o artigo.'},400);}
};