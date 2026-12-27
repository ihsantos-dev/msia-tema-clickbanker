import React,{useCallback,useEffect,useState} from 'react';
import {Radar,RefreshCw,Trash2,ArrowUpRight,Lightbulb,Search,Package,FilePenLine} from 'lucide-react';
type Item={id:string;topic:string;keyword:string;intent:string;audience:string;angle:string;productIdeas:string[];score:number;rationale:string;status:'new'|'reviewing'|'used'|'archived';createdAt:string};
const statusLabel:Record<string,string>={new:'Nova',reviewing:'Em análise',used:'Utilizada',archived:'Arquivada'};
const intentLabel:Record<string,string>={informational:'Informacional',commercial:'Comercial',transactional:'Transacional',navigational:'Navegacional'};
export default function OpportunityRadar(){
 const [niche,setNiche]=useState('');const [context,setContext]=useState('');const [items,setItems]=useState<Item[]>([]);
 const [loading,setLoading]=useState(false);const [busy,setBusy]=useState('');const [error,setError]=useState('');const [notice,setNotice]=useState('');const [sourceNotice,setSourceNotice]=useState('');
 const request=useCallback(async(method:string,body?:unknown)=>{
  const response=await fetch('/api/admin/opportunities',{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'Não foi possível concluir a operação.');return data;
 },[]);
 useEffect(()=>{request('GET').then(d=>setItems(d.opportunities||[])).catch(e=>setError(e.message));},[request]);
 useEffect(()=>{const params=new URLSearchParams(window.location.search);const trend=params.get('niche');const region=params.get('region');if(trend){setNiche(trend.slice(0,180));setContext(`Assunto identificado no Google Trends (${region||'região não informada'}). Investigue necessidades relacionadas, possíveis categorias de produtos e intenção comercial. Trate o assunto como sinal inicial, não como prova de vendas ou procura por um produto específico.`);setSourceNotice(`Você selecionou “${trend.slice(0,120)}” no Radar de tendências. O assunto é um sinal inicial; as ideias geradas ainda precisam de validação em catálogos e fontes independentes.`);}},[]);
 const generate=async(e:React.FormEvent)=>{e.preventDefault();setLoading(true);setError('');setNotice('');try{const d=await request('POST',{niche,context});setItems(d.opportunities);setNotice(d.created+' oportunidades adicionadas ao Radar.');}catch(e:any){setError(e.message);}finally{setLoading(false);}};
 const update=async(item:Item,status:Item['status'])=>{setBusy(item.id);setError('');try{const d=await request('PATCH',{id:item.id,status});setItems(d.opportunities);}catch(e:any){setError(e.message);}finally{setBusy('');}};
 const remove=async(item:Item)=>{if(!window.confirm('Remover esta oportunidade do Radar?'))return;setBusy(item.id);try{const d=await request('DELETE',{id:item.id});setItems(d.opportunities);}catch(e:any){setError(e.message);}finally{setBusy('');}};
 const createDraft=async(item:Item)=>{
  setBusy(item.id);setError('');setNotice('');
  const slug=item.topic.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,180).replace(/-+$/g,'');
  const outlines=[
   {level:'h2',text:'O que você precisa saber sobre '+item.keyword},
   {level:'h2',text:'Como avaliar as principais opções e características'},
   {level:'h2',text:'Critérios importantes antes de escolher'},
   {level:'h2',text:'Erros comuns e cuidados para evitar decisões ruins'},
   {level:'h2',text:'Conclusão: como escolher a melhor solução para seu caso'}
  ];
  if(item.productIdeas.length)outlines.splice(3,0,{level:'h2',text:'Categorias de produtos e recursos que vale comparar: '+item.productIdeas.slice(0,2).join(' e ').slice(0,150)});
  try{
   const response=await fetch('/api/admin/plugins/ai/generate-draft',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
    postType:'informational',title:item.topic,slug,author:'Equipe Editorial',category:'Geral',outlines
   })});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.success)throw new Error(result.error||'Não foi possível gerar o artigo.');
   try{const updated=await request('PATCH',{id:item.id,status:'used'});setItems(updated.opportunities);}catch{/* A geração do rascunho não depende da atualização do status. */}
   sessionStorage.setItem('clickbanker_ai_draft',JSON.stringify({title:result.title,slug:result.slug,author:result.author,category:result.category,content:result.content}));
   window.location.assign('/admin/posts/new');
  }catch(e:any){setError(e.message||'Falha ao gerar o artigo.');setBusy('');}
 };
 return <div className="space-y-6">
  <form onSubmit={generate} className="rounded-xl border border-border bg-surface p-5 space-y-4">
   <div className="flex items-center gap-2"><Radar className="w-5 h-5 text-primary"/><h2 className="font-semibold text-ink">Encontrar oportunidades</h2></div>
   {sourceNotice&&<div role="status" className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{sourceNotice}</div>}
  <label className="block text-sm font-medium text-ink">Nicho ou assunto
    <input value={niche} onChange={e=>setNiche(e.target.value)} maxLength={180} required minLength={3} placeholder="Ex.: cafeteiras para pequenos apartamentos" className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm"/>
   </label>
   <label className="block text-sm font-medium text-ink">Contexto (opcional)
    <textarea value={context} onChange={e=>setContext(e.target.value)} maxLength={700} rows={2} placeholder="Público, faixa de preço, tipo de produto ou abordagem editorial..." className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm"/>
   </label>
   <button disabled={loading||niche.trim().length<3} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><span>{loading?<RefreshCw className="w-4 h-4 animate-spin"/>:<Lightbulb className="w-4 h-4"/>}</span>{loading?'Gerando ideias...':'Gerar 5 oportunidades'}</button>
   <p className="text-xs text-ink-faint">Usa o Workers AI já configurado. As sugestões são salvas como novas oportunidades e não criam artigos automaticamente.</p>
  </form>
  {error&&<div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
  {notice&&<div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
  <div className="flex items-center justify-between"><div><h2 className="text-lg font-semibold text-ink">Oportunidades salvas</h2><p className="text-xs text-ink-muted">{items.length} registradas (limite de 100)</p></div><button onClick={()=>request('GET').then(d=>setItems(d.opportunities)).catch(e=>setError(e.message))} className="inline-flex items-center gap-1 text-sm text-primary"><RefreshCw className="w-4 h-4"/>Atualizar</button></div>
  {!items.length?<div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-ink-muted"><Search className="mx-auto mb-2 h-7 w-7 opacity-40"/>Nenhuma oportunidade ainda. Informe um nicho acima para começar.</div>:
   <div className="grid gap-4">{items.map(item=><article key={item.id} className="rounded-xl border border-border bg-surface p-5 space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full bg-primary-soft px-2 py-1 text-primary">{intentLabel[item.intent]||item.intent}</span><span className="rounded-full bg-elev px-2 py-1 text-ink-muted">{statusLabel[item.status]}</span></div><h3 className="mt-2 text-base font-semibold text-ink">{item.topic}</h3><p className="mt-1 text-sm text-ink-muted">Palavra-chave: <strong>{item.keyword}</strong></p></div><div className="shrink-0 text-center"><div className="text-2xl font-bold text-primary">{item.score}</div><div className="text-[10px] text-ink-faint">nota estimada</div></div></div>
    <p className="text-sm text-ink-muted">{item.angle}</p><p className="text-xs text-ink-faint">Público: {item.audience}</p>
    {item.productIdeas?.length>0&&<div className="flex flex-wrap gap-2">{item.productIdeas.map((p,i)=><span key={i} className="inline-flex items-center gap-1 rounded-md bg-elev px-2 py-1 text-xs text-ink-muted"><Package className="h-3 w-3"/>{p}</span>)}</div>}
    <p className="text-xs text-ink-faint">Critério: {item.rationale}</p>
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
     <label className="text-xs text-ink-muted">Status</label><select disabled={busy===item.id} value={item.status} onChange={e=>update(item,e.target.value as Item['status'])} className="rounded-md border border-border bg-white px-2 py-1.5 text-xs">{Object.entries(statusLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
     <button type="button" disabled={busy===item.id} onClick={()=>createDraft(item)} className="ml-auto inline-flex items-center gap-1 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><FilePenLine className="h-3.5 w-3.5"/>{busy===item.id?'Gerando artigo...':'Gerar artigo com IA'}</button>
     <button disabled={busy===item.id} onClick={()=>remove(item)} aria-label="Remover oportunidade" className="rounded-md p-2 text-ink-faint hover:bg-red-50 hover:text-red-700"><Trash2 className="h-4 w-4"/></button>
    </div>
   </article>)}</div>}
 </div>;
}
