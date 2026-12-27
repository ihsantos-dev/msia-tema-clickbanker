import type { APIRoute } from 'astro';
import { consumeAiGenerationSlot } from '../../../lib/aiGenerationLimit';

export const prerender = false;
const KEY = 'opportunity_radar_v1';
const MAX_BODY = 12_000;
type Opportunity = {
  id: string; topic: string; keyword: string; intent: 'informational'|'commercial'|'transactional'|'navigational';
  audience: string; angle: string; productIdeas: string[]; score: number; rationale: string;
  status: 'new'|'reviewing'|'used'|'archived'; createdAt: string;
};
const json = (data: unknown, status=200) => new Response(JSON.stringify(data), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
async function readBody(request: Request): Promise<any|null> {
  const length=Number(request.headers.get('content-length')||0);
  if(length>MAX_BODY||!request.body)return null;
  const reader=request.body.getReader(), chunks:Uint8Array[]=[];let total=0;
  try { while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();return null;}chunks.push(value);} }
  finally {reader.releaseLock();}
  const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{return null;}
}
async function load(db:D1Database):Promise<Opportunity[]>{
  const row=await db.prepare('SELECT setting_json FROM app_settings WHERE setting_key = ?').bind(KEY).first<{setting_json:string}>();
  if(!row?.setting_json)return [];
  try {const value=JSON.parse(row.setting_json);return Array.isArray(value)?value.slice(0,100):[];}catch{return [];}
}
async function save(db:D1Database, items:Opportunity[]){
  await db.prepare("INSERT INTO app_settings(setting_key,setting_json,updated_at) VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_json=excluded.setting_json,updated_at=excluded.updated_at")
    .bind(KEY,JSON.stringify(items.slice(0,100))).run();
}
const clean=(v:unknown,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
function normalizeIntent(v:unknown):Opportunity['intent']{
  return ['informational','commercial','transactional','navigational'].includes(String(v))?v as Opportunity['intent']:'informational';
}
export const GET:APIRoute=async({locals})=>{
  const env=((locals as any).cloudflareEnv ?? {});if(!env.DB)return json({error:'Banco D1 indisponível.'},503);
  try{return json({success:true,opportunities:await load(env.DB)});}catch{return json({error:'Não foi possível carregar o Radar.'},500);}
};
export const POST:APIRoute=async({locals,request})=>{
  const env=((locals as any).cloudflareEnv ?? {});
  if(!env.DB)return json({error:'Banco D1 indisponível.'},503);
  if(!env.AI)return json({error:'Workers AI não está configurado neste Worker.'},503);
  const body=await readBody(request);
  if(!body)return json({error:'Envie um JSON válido de até 12 KB.'},400);
  const niche=clean(body.niche,180), context=clean(body.context,700);
  if(niche.length<3)return json({error:'Informe um nicho ou tema com pelo menos 3 caracteres.'},400);
  const quota=await consumeAiGenerationSlot(env.DB);
  if(!quota.allowed)return json({code:'AI_GENERATION_RATE_LIMITED',error:'Limite de IA atingido: são permitidas 3 gerações por hora para todo o painel administrativo.'},429);
  const prompt=`Crie exatamente 5 oportunidades editoriais para um site de marketing de afiliados.
Nicho: ${niche}
Contexto adicional: ${context||'Nenhum.'}
Retorne somente JSON válido no formato {"opportunities":[{"topic":"...","keyword":"...","intent":"informational|commercial|transactional|navigational","audience":"...","angle":"...","productIdeas":["..."],"score":0,"rationale":"..."}]}.
Regras: português brasileiro; temas específicos e úteis; não invente volume de busca, CPC, concorrência, tendências, dados ou estatísticas; score é apenas uma estimativa editorial de 0 a 100 baseada em clareza da intenção, utilidade e potencial de conteúdo; produtos são categorias/ideias, não recomendações verificadas; evite afirmações factuais sem fonte. Cada campo deve ser conciso.`;
  try{
    const result=await env.AI.run(env.AI_TEXT_MODEL||'@cf/google/gemma-4-26b-a4b-it',{messages:[
      {role:'system',content:'Você é um estrategista editorial de SEO. Seja criterioso, transparente e não fabrique métricas.'},
      {role:'user',content:prompt}
    ],max_tokens:1800,temperature:0.45});
    const raw=typeof result?.response==='string'?result.response:'';
    const match=raw.match(/\{[\s\S]*\}/);
    if(!match) return json({error:'A IA não retornou uma lista estruturada. Tente novamente.'},502);
    const parsed=JSON.parse(match[0]);
    if(!Array.isArray(parsed.opportunities))return json({error:'Formato de resposta da IA inválido.'},502);
    const current=await load(env.DB);
    const createdAt=new Date().toISOString();
    const additions=parsed.opportunities.slice(0,5).map((item:any):Opportunity=>({
      id:crypto.randomUUID(),topic:clean(item.topic,180),keyword:clean(item.keyword,180),
      intent:normalizeIntent(item.intent),audience:clean(item.audience,240),angle:clean(item.angle,500),
      productIdeas:Array.isArray(item.productIdeas)?item.productIdeas.slice(0,5).map((v:unknown)=>clean(v,100)).filter(Boolean):[],
      score:Math.max(0,Math.min(100,Math.round(Number(item.score)||0))),rationale:clean(item.rationale,400),
      status:'new',createdAt
    })).filter((item:Opportunity)=>item.topic&&item.keyword);
    if(!additions.length)return json({error:'A IA não gerou oportunidades válidas. Tente outro nicho.'},502);
    const combined=[...additions,...current].slice(0,100);
    await save(env.DB,combined);
    return json({success:true,created:additions.length,opportunities:combined});
  }catch(error){
    return json({error:'Falha ao gerar oportunidades com Workers AI. Verifique a configuração do modelo e tente novamente.'},502);
  }
};
export const PATCH:APIRoute=async({locals,request})=>{
  const env=((locals as any).cloudflareEnv ?? {});if(!env.DB)return json({error:'Banco D1 indisponível.'},503);
  const body=await readBody(request);if(!body||typeof body.id!=='string'||!['new','reviewing','used','archived'].includes(body.status))return json({error:'Atualização inválida.'},400);
  try{const items=await load(env.DB);const index=items.findIndex(x=>x.id===body.id);if(index<0)return json({error:'Oportunidade não encontrada.'},404);items[index]={...items[index],status:body.status};await save(env.DB,items);return json({success:true,opportunities:items});}
  catch{return json({error:'Não foi possível atualizar a oportunidade.'},500);}
};
export const DELETE:APIRoute=async({locals,request})=>{
  const env=((locals as any).cloudflareEnv ?? {});if(!env.DB)return json({error:'Banco D1 indisponível.'},503);
  const body=await readBody(request);if(!body||typeof body.id!=='string')return json({error:'Identificador inválido.'},400);
  try{const items=(await load(env.DB)).filter(x=>x.id!==body.id);await save(env.DB,items);return json({success:true,opportunities:items});}
  catch{return json({error:'Não foi possível remover a oportunidade.'},500);}
};
