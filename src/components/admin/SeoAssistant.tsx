import React, { useMemo, useState } from 'react';
import { Clipboard, CheckCircle2, AlertCircle, Search, WandSparkles } from 'lucide-react';

const plainText = (value: string) => value
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

const slugify = (value: string) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

export default function SeoAssistant() {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [keyword, setKeyword] = useState('');
  const [content, setContent] = useState('');
  const [copied, setCopied] = useState('');
  const analysis = useMemo(() => {
    const text = plainText(content);
    const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
    const lower = text.toLocaleLowerCase('pt-BR');
    const term = keyword.trim().toLocaleLowerCase('pt-BR');
    const titleHas = !!term && title.toLocaleLowerCase('pt-BR').includes(term);
    const slugHas = !!term && slug.toLocaleLowerCase('pt-BR').includes(slugify(term));
    const descHas = !!term && description.toLocaleLowerCase('pt-BR').includes(term);
    const contentHas = !!term && lower.includes(term);
    const h2 = (content.match(/<h2\b|^##\s/gim) || []).length;
    const h3 = (content.match(/<h3\b|^###\s/gim) || []).length;
    const links = (content.match(/<a\b/gi) || []).length;
    const images = (content.match(/<img\b/gi) || []).length;
    const checks = [
      { label: 'Título entre 45 e 65 caracteres', ok: title.length >= 45 && title.length <= 65, detail: `${title.length}/65 caracteres` },
      { label: 'Palavra-chave no título', ok: titleHas, detail: titleHas ? 'Encontrada' : 'Ainda não encontrada' },
      { label: 'Slug curto e legível', ok: slug.length > 0 && slug.length <= 75 && !slug.endsWith('-'), detail: `${slug.length} caracteres` },
      { label: 'Palavra-chave no slug', ok: slugHas, detail: slugHas ? 'Encontrada' : 'Ainda não encontrada' },
      { label: 'Meta description entre 120 e 160 caracteres', ok: description.length >= 120 && description.length <= 160, detail: `${description.length}/160 caracteres` },
      { label: 'Palavra-chave na meta description', ok: descHas, detail: descHas ? 'Encontrada' : 'Ainda não encontrada' },
      { label: 'Conteúdo com pelo menos 600 palavras', ok: words >= 600, detail: `${words} palavras` },
      { label: 'Palavra-chave no conteúdo', ok: contentHas, detail: contentHas ? 'Encontrada' : 'Ainda não encontrada' },
      { label: 'Subtítulos para organizar o texto', ok: h2 >= 2, detail: `${h2} H2 e ${h3} H3` },
      { label: 'Links úteis no artigo', ok: links >= 1, detail: `${links} links` },
      { label: 'Imagem com texto alternativo', ok: images >= 1 && /<img[^>]+alt=["'][^"']+["']/i.test(content), detail: `${images} imagens detectadas` },
    ];
    return { words, checks, score: Math.round(checks.filter(x => x.ok).length / checks.length * 100), h2, h3 };
  }, [title, slug, description, keyword, content]);
  const suggestedDescription = useMemo(() => {
    const text = plainText(content);
    if (!text) return '';
    const sentence = text.split(/(?<=[.!?])\s+/).find(x => x.length >= 70) || text;
    const prefix = keyword.trim() && !sentence.toLocaleLowerCase('pt-BR').includes(keyword.trim().toLocaleLowerCase('pt-BR'))
      ? `${keyword.trim()}: ` : '';
    return (prefix + sentence).slice(0, 157).replace(/[\s,;:-]+$/, '') + (prefix.length + sentence.length > 157 ? '…' : '');
  }, [content, keyword]);
  const copy = async (key: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(key); window.setTimeout(() => setCopied(''), 1800); } catch { setCopied(''); }
  };
  const input = 'mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20';
  return <div className="mx-auto max-w-5xl space-y-6">
    <div className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-center gap-2"><Search className="h-5 w-5 text-primary"/><h2 className="font-semibold text-ink">Análise SEO do artigo</h2></div>
      <p className="mt-1 text-sm text-ink-muted">Cole os dados do artigo para receber uma análise editorial local. Não usa API paga nem envia seu conteúdo para serviços externos.</p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="text-sm font-medium text-ink">Título SEO<input className={input} value={title} onChange={e=>setTitle(e.target.value)} maxLength={180} placeholder="Título principal do artigo"/></label>
        <label className="text-sm font-medium text-ink">Palavra-chave principal<input className={input} value={keyword} onChange={e=>setKeyword(e.target.value)} maxLength={100} placeholder="Ex.: melhor cafeteira compacta"/></label>
        <label className="text-sm font-medium text-ink md:col-span-2">Slug / URL<input className={input} value={slug} onChange={e=>setSlug(e.target.value)} placeholder="melhor-cafeteira-compacta"/><button type="button" onClick={()=>setSlug(slugify(title))} className="mt-2 text-xs font-semibold text-primary">Gerar slug a partir do título</button></label>
        <label className="text-sm font-medium text-ink md:col-span-2">Meta description<textarea className={input+' resize-y'} rows={3} value={description} onChange={e=>setDescription(e.target.value)} maxLength={200} placeholder="Resumo claro e atrativo do artigo."/></label>
        {suggestedDescription && <div className="md:col-span-2 rounded-lg bg-elev p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold text-ink">Sugestão de meta description</p><button type="button" onClick={()=>setDescription(suggestedDescription)} className="text-xs font-semibold text-primary">Usar sugestão</button></div><p className="mt-1 text-sm text-ink-muted">{suggestedDescription}</p></div>}
        <label className="text-sm font-medium text-ink md:col-span-2">Conteúdo do artigo (HTML ou texto)<textarea className={input+' resize-y'} rows={12} value={content} onChange={e=>setContent(e.target.value)} placeholder="Cole aqui o conteúdo do editor. A análise identifica palavras, subtítulos, links e imagens."/></label>
      </div>
    </div>
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <div className="rounded-xl border border-border bg-surface p-5 text-center"><p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Pontuação editorial</p><p className="my-3 text-5xl font-bold text-primary">{analysis.score}</p><p className="text-xs text-ink-muted">de 100 pontos · {analysis.checks.filter(x=>x.ok).length}/{analysis.checks.length} critérios</p><p className="mt-3 text-xs text-ink-faint">Checklist orientativo, não representa posição ou garantia de ranking no Google.</p></div>
      <div className="rounded-xl border border-border bg-surface p-5"><h3 className="font-semibold text-ink">Checklist de otimização</h3><div className="mt-3 grid gap-3 sm:grid-cols-2">{analysis.checks.map((item,i)=><div key={i} className="flex gap-2 text-sm"><span className={item.ok?'text-emerald-600':'text-amber-600'}>{item.ok?<CheckCircle2 className="h-4 w-4"/>:<AlertCircle className="h-4 w-4"/>}</span><div><p className="font-medium text-ink">{item.label}</p><p className="text-xs text-ink-faint">{item.detail}</p></div></div>)}</div></div>
    </div>
    <div className="rounded-xl border border-border bg-surface p-5"><h3 className="font-semibold text-ink">Ações rápidas</h3><p className="mt-1 text-xs text-ink-muted">Copie os campos para aplicar no editor do artigo.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" onClick={()=>copy('title',title)} disabled={!title} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink disabled:opacity-40"><Clipboard className="h-3.5 w-3.5"/>{copied==='title'?'Copiado':'Copiar título'}</button><button type="button" onClick={()=>copy('description',description)} disabled={!description} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink disabled:opacity-40"><Clipboard className="h-3.5 w-3.5"/>{copied==='description'?'Copiado':'Copiar descrição'}</button><button type="button" onClick={()=>copy('slug',slug)} disabled={!slug} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink disabled:opacity-40"><Clipboard className="h-3.5 w-3.5"/>{copied==='slug'?'Copiado':'Copiar slug'}</button></div></div>
  </div>;
}
