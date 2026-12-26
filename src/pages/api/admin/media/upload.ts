import type { APIRoute } from 'astro';
export const prerender=false;
type Env={MEDIA?:R2Bucket};
const types:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/avif':'avif'};
const MAX_REQUEST_BYTES=9*1024*1024;
async function boundedRequest(request:Request):Promise<Request|null>{
 if(!request.body)return null;
 const reader=request.body.getReader(),chunks:ArrayBuffer[]=[];let total=0;
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>MAX_REQUEST_BYTES){await reader.cancel();return null;}
   chunks.push(value.slice().buffer as ArrayBuffer);
  }
 }finally{reader.releaseLock();}
 const headers=new Headers(request.headers);headers.delete('content-length');
 return new Request(request.url,{method:request.method,headers,body:new Blob(chunks)});
}
export const POST:APIRoute=async({locals,request})=>{
 const bucket=(((locals as any).runtime?.env??{}) as Env).MEDIA;
 const json=(d:unknown,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
 if(!bucket)return json({error:'Binding R2 (MEDIA) não configurado.'},503);
 const declaredLength=Number(request.headers.get('content-length')||0);
 if(Number.isFinite(declaredLength)&&declaredLength>MAX_REQUEST_BYTES)return json({error:'A requisição excede o limite de 9 MB.'},413);
 try{
  const limited=await boundedRequest(request);
  if(!limited)return json({error:'A requisição excede o limite de 9 MB ou está vazia.'},413);
  const form=await limited.formData(),file=form.get('file');if(!(file instanceof File))return json({error:'Selecione uma imagem.'},400);
  const requestedFolder=String(form.get('folder')||'images');
  const folder=['blog','images','products','avatars','site'].includes(requestedFolder)?requestedFolder:'images';
  const label=String(form.get('label')||'image').toLowerCase().replace(/[^a-z0-9-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50)||'image';
  const ext=types[file.type];if(!ext)return json({error:'Formato não permitido. Use JPG, PNG, WebP, GIF ou AVIF.'},415);
  if(file.size<=0||file.size>8*1024*1024)return json({error:'A imagem deve ter até 8 MB.'},413);
  const b=new Uint8Array(await file.arrayBuffer()),sig=String.fromCharCode(...b.slice(0,12));
  const valid=file.type==='image/jpeg'?b[0]===255&&b[1]===216:file.type==='image/png'?sig.startsWith('\x89PNG'):file.type==='image/gif'?sig.startsWith('GIF8'):file.type==='image/webp'?sig.startsWith('RIFF')&&sig.slice(8,12)==='WEBP':file.type==='image/avif'?sig.slice(4,8)==='ftyp'&&(sig.slice(8,12)==='avif'||sig.slice(8,12)==='avis'):false;
  if(!valid)return json({error:'O conteúdo não corresponde ao formato informado.'},415);
  const key=folder+'/'+new Date().toISOString().slice(0,10)+'/'+label+'-'+crypto.randomUUID()+'.'+ext;
  await bucket.put(key,b,{httpMetadata:{contentType:file.type,cacheControl:'public, max-age=31536000, immutable'}});
  return json({success:true,key,url:'/media/'+key},201);
 }catch{return json({error:'Não foi possível enviar a imagem.'},500);}
};