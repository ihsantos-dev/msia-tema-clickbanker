import type { APIRoute } from 'astro';
export const prerender=false;
type Env={MEDIA?:R2Bucket};
export const GET:APIRoute=async({locals,params})=>{
 const bucket=(((locals as any).runtime?.env??{}) as Env).MEDIA;if(!bucket)return new Response('Media storage unavailable.',{status:503});
 const key=params.key||'';if(!key||key.includes('..')||key.startsWith('/'))return new Response('Not found.',{status:404});
 const obj=await bucket.get(key);if(!obj)return new Response('Not found.',{status:404});
 const h=new Headers();obj.writeHttpMetadata(h);h.set('etag',obj.httpEtag);h.set('Cache-Control','public, max-age=31536000, immutable');h.set('X-Content-Type-Options','nosniff');return new Response(obj.body,{headers:h});
};