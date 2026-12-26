import type { APIRoute } from 'astro';
import { sanitizeHtml } from '../../../../lib/sanitizeHtml';
import { isSafeImageSource } from '../../../../lib/safeImageSource';
import { isSafeImageSource } from '../../../../lib/safeImageSource';

async function readTextLimited(request: Request, maxBytes = 550_000): Promise<string | null> {
 const declared = Number(request.headers.get('content-length') || 0);
 if (declared > maxBytes || !request.body) return null;
 const reader = request.body.getReader();
 const chunks: Uint8Array[] = [];
 let total = 0;
 try {
  while (true) {
   const { done, value } = await reader.read();
   if (done) break;
   total += value.byteLength;
   if (total > maxBytes) { await reader.cancel(); return null; }
   chunks.push(value);
  }
 } finally { reader.releaseLock(); }
 const bytes = new Uint8Array(total);
 let offset = 0;
 for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
 return new TextDecoder().decode(bytes);
}

export const prerender=false;
type Env={DB?:D1Database};
const dbFrom=(l:App.Locals)=>(((l as any).runtime?.env??{}) as Env).DB??null;
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const valid=(s:string)=>s.length<=180&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
function normalize(p:any) {
 if(!p || typeof p!=='object' || Array.isArray(p) || !valid(typeof p.slug==='string'?p.slug:'')) throw new Error('Slug inválido.');
 if(typeof p.title!=='string'||!p.title.trim()||typeof p.content!=='string'||!p.content.trim()||!p.pubDate) throw new Error('Título, data e conteúdo são obrigatórios.');
 if(p.title.length>240||p.content.length>500000) throw new Error('Artigo excede o limite permitido.');
 if(p.description!==undefined&&(typeof p.description!=='string'||p.description.length>2000))throw new Error('Descrição muito longa.');
 if(p.heroImage!==undefined&&!isSafeImageSource(p.heroImage))throw new Error('Imagem de capa inválida.');
 if(p.category!==undefined&&(typeof p.category!=='string'||p.category.length>160))throw new Error('Categoria inválida.');
 if(p.author!==undefined&&(typeof p.author!=='string'||p.author.length>160))throw new Error('Autor inválido.');
 if(p.updatedDate!==undefined&&p.updatedDate!==null&&p.updatedDate!==''&&!Number.isFinite(new Date(p.updatedDate).getTime()))throw new Error('Data de atualização inválida.');
 if(p.metadata!==undefined&&(!p.metadata||typeof p.metadata!=='object'||Array.isArray(p.metadata)))throw new Error('Metadados inválidos.');
 const date=new Date(p.pubDate); if(!Number.isFinite(date.getTime())) throw new Error('Data inválida.');
 return {slug:p.slug,title:p.title.trim(),description:p.description||'',pubDate:date.toISOString(),updatedDate:p.updatedDate?new Date(p.updatedDate).toISOString():null,heroImage:p.heroImage||'',category:p.category||'',author:p.author||'',draft:p.draft===true,content:p.content,metadata:p.metadata&&typeof p.metadata==='object'&&!Array.isArray(p.metadata)?p.metadata:{}};
}
export const GET:APIRoute=async({locals,params})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{const r=await db.prepare('SELECT slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json FROM blog_posts WHERE slug=?').bind(slug).first<any>();if(!r)return json({error:'Artigo não encontrado.'},404);return json({slug:r.slug,title:r.title,description:r.description,pubDate:r.pub_date,updatedDate:r.updated_date,heroImage:r.hero_image,category:r.category,author:r.author,draft:r.draft===1,content:await sanitizeHtml(r.content_html||''),metadata:JSON.parse(r.metadata_json||'{}')});}catch{return json({error:'Não foi possível consultar o artigo.'},500);}
};
export const PUT:APIRoute=async({locals,params,request})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{
  const raw=await readTextLimited(request);if(raw===null)return json({error:'Artigo muito grande ou corpo ausente.'},413);
  const p=JSON.parse(raw);
  if(p?.updatedDate && !Number.isFinite(new Date(p.updatedDate).getTime()))return json({error:'Data de atualização inválida.'},400);
  if(p?.metadata!==undefined && (!p.metadata || typeof p.metadata!=='object' || Array.isArray(p.metadata)))return json({error:'Metadados inválidos.'},400);
  if(p?.description!==undefined && (typeof p.description!=='string'||p.description.length>2000))return json({error:'Descrição muito longa.'},400);
  if(p?.heroImage!==undefined && !isSafeImageSource(p.heroImage))return json({error:'Imagem de capa inválida.'},400);
  if(p?.category!==undefined && (typeof p.category!=='string'||p.category.length>160))return json({error:'Categoria inválida.'},400);
  if(p?.author!==undefined && (typeof p.author!=='string'||p.author.length>160))return json({error:'Autor inválido.'},400);
  const item=normalize(p);
  item.content=await sanitizeHtml(item.content);
  const r=await db.prepare("UPDATE blog_posts SET slug=?,title=?,description=?,pub_date=?,updated_date=?,hero_image=?,category=?,author=?,draft=?,content_html=?,metadata_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE slug=?")
   .bind(item.slug,item.title,item.description,item.pubDate,item.updatedDate,item.heroImage,item.category,item.author,item.draft?1:0,item.content,JSON.stringify(item.metadata),slug).run();
  return r.meta.changes?json({success:true,slug:item.slug}):json({error:'Artigo não encontrado.'},404);
 }catch(e:any){const m=String(e?.message||'');return json({error:m||'Não foi possível atualizar o artigo.'},400);}
};
export const DELETE:APIRoute=async({locals,params})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{const r=await db.prepare('DELETE FROM blog_posts WHERE slug=?').bind(slug).run();return r.meta.changes?json({success:true}):json({error:'Artigo não encontrado.'},404);}catch{return json({error:'Não foi possível excluir o artigo.'},500);}
};