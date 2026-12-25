import type { APIRoute } from 'astro';
export const prerender=false;
type Env={DB?:D1Database};
const dbFrom=(l:App.Locals)=>(((l as any).runtime?.env??{}) as Env).DB??null;
const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const valid=(s:string)=>s.length<=180&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s);
export const GET:APIRoute=async({locals,params})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{const r=await db.prepare('SELECT slug,title,description,pub_date,updated_date,hero_image,category,author,draft,content_html,metadata_json FROM blog_posts WHERE slug=?').bind(slug).first<any>();if(!r)return json({error:'Artigo não encontrado.'},404);return json({slug:r.slug,title:r.title,description:r.description,pubDate:r.pub_date,updatedDate:r.updated_date,heroImage:r.hero_image,category:r.category,author:r.author,draft:r.draft===1,content:r.content_html,metadata:JSON.parse(r.metadata_json||'{}')});}catch{return json({error:'Não foi possível consultar o artigo.'},500);}
};
export const PUT:APIRoute=async({locals,params,request})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>550000)return json({error:'Artigo muito grande.'},413);const p=JSON.parse(raw);if(typeof p.slug!=='string'||p.slug.length>180||! /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(p.slug))return json({error:'Novo slug inválido.'},400);if(!p.title?.trim()||!p.content?.trim()||!p.pubDate)return json({error:'Título, data e conteúdo são obrigatórios.'},400);const dt=new Date(p.pubDate);if(!Number.isFinite(dt.getTime()))return json({error:'Data inválida.'},400);
 const r=await db.prepare("UPDATE blog_posts SET slug=?,title=?,description=?,pub_date=?,updated_date=?,hero_image=?,category=?,author=?,draft=?,content_html=?,metadata_json=?,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE slug=?").bind(p.slug,String(p.title).trim(),String(p.description||''),dt.toISOString(),p.updatedDate?new Date(p.updatedDate).toISOString():null,String(p.heroImage||''),String(p.category||''),String(p.author||''),p.draft===true?1:0,String(p.content),JSON.stringify(p.metadata&&typeof p.metadata==='object'?p.metadata:{}),slug).run();return r.meta.changes?json({success:true,slug}):json({error:'Artigo não encontrado.'},404);
 }catch(e:any){return json({error:e?.message||'Não foi possível atualizar o artigo.'},400);}
};
export const DELETE:APIRoute=async({locals,params})=>{
 const db=dbFrom(locals),slug=params.slug||'';if(!db)return json({error:'Binding D1 (DB) não configurado.'},503);if(!valid(slug))return json({error:'Slug inválido.'},400);
 try{const r=await db.prepare('DELETE FROM blog_posts WHERE slug=?').bind(slug).run();return r.meta.changes?json({success:true}):json({error:'Artigo não encontrado.'},404);}catch{return json({error:'Não foi possível excluir o artigo.'},500);}
};