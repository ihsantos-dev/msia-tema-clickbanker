import React, { useState } from 'react';
import { Sparkles, FileText, Loader2, ArrowRight, CheckCircle2 } from 'lucide-react';

const slugify = (value: string) => value.toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

function extractMetaDescription(brief: string): string {
  const line = brief.split('\\n').find(item => /meta\\s*description/i.test(item));
  if (!line) return '';
  const value = line.replace(/^.*?meta\\s*description\\s*[:：-]?\\s*/i, '')
    .replace(/^\\*+|\\*+$/g, '').replace(/^["'“”]|["'“”]$/g, '').trim();
  return value.length > 155 ? value.slice(0, 152).replace(/\\s+\\S*$/, '') + '...' : value;
}

function extractSections(brief: string, topic: string): string[] {
  const excluded = /briefing|estrutura|palavra-chave|intenção|título|meta description|slug|perguntas frequentes|links internos|checklist|conclusão/i;
  const headings = brief.split('\n')
    .map(line => line.trim().replace(/^#{1,4}\s*/, '').replace(/^[-*]\s*/, ''))
    .filter(line => line.length >= 8 && line.length <= 150 && !excluded.test(line))
    .filter(line => !/^\d+[.)]\s/.test(line))
    .slice(0, 7);
  const unique = [...new Set(headings)];
  return (unique.length >= 3 ? unique : [
    `O que você precisa saber sobre ${topic}`,
    'Principais características e critérios de avaliação',
    'Como comparar as opções disponíveis',
    'Erros comuns e cuidados antes de decidir',
    'Dúvidas frequentes e recomendações finais',
  ]).slice(0, 7);
}

export default function AiSeoArticleBuilder() {
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('');
  const [keyword, setKeyword] = useState('');
  const [brief, setBrief] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const createBrief = async () => {
    if (!topic.trim()) { setStatus('Informe o assunto do artigo.'); return; }
    setBusy(true); setReady(false); setBrief('');
    try {
      const response = await fetch('/api/admin/seo-assistant', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), audience: audience.trim(), keyword: keyword.trim(), intent: 'informacional' }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || typeof data.brief !== 'string') throw new Error(data.error || 'Falha ao criar briefing.');
      setBrief(data.brief); setReady(true); setStatus('Briefing SEO criado. Revise e gere o artigo quando estiver pronto.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Não foi possível criar o briefing.');
    } finally { setBusy(false); }
  };

  const createArticle = async () => {
    if (!brief || !topic.trim()) return;
    setBusy(true); setStatus('Gerando artigo completo. Isso pode levar alguns minutos…');
    try {
      const title = topic.trim();
      const outlines = extractSections(brief, title).map(text => ({ level: 'h2', text: text.slice(0, 180), minWords: 125 }));
      const response = await fetch('/api/admin/plugins/ai/generate-draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title, slug: slugify(title), author: 'Equipe Editorial', category: 'Geral',
          postType: 'informational', outlines, keyword: keyword.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || typeof data.content !== 'string') throw new Error(data.error || 'Falha ao gerar artigo.');
      sessionStorage.setItem('clickbanker_ai_draft', JSON.stringify({
        title: data.title, slug: data.slug, author: data.author, category: data.category,
        content: data.content, description: extractMetaDescription(brief) || keyword.trim() || title,
      }));
      window.location.href = '/admin/posts/new';
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Não foi possível gerar o artigo.');
      setBusy(false);
    }
  };

  return <section className="mb-6 rounded-xl border border-border bg-surface p-5">
    <div className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-primary"/><h2 className="font-semibold text-ink">Transformar ideia em artigo com IA</h2></div>
    <p className="mt-1 text-sm text-ink-muted">Crie um briefing SEO e use sua estrutura para gerar um artigo completo no editor. O resultado será um rascunho, nunca publicado automaticamente.</p>
    <div className="mt-4 grid gap-4 md:grid-cols-2">
      <label className="text-sm font-medium text-ink md:col-span-2">Assunto ou título do artigo
        <input value={topic} onChange={e=>setTopic(e.target.value)} maxLength={180} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-ink" placeholder="Ex.: Como escolher uma cafeteira para apartamento"/>
      </label>
      <label className="text-sm font-medium text-ink">Público-alvo
        <input value={audience} onChange={e=>setAudience(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-ink" placeholder="Ex.: pessoas que moram sozinhas"/>
      </label>
      <label className="text-sm font-medium text-ink">Palavra-chave principal (opcional)
        <input value={keyword} onChange={e=>setKeyword(e.target.value)} maxLength={100} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm text-ink" placeholder="Ex.: cafeteira compacta"/>
      </label>
    </div>
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" onClick={createBrief} disabled={busy || !topic.trim()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
        {busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Sparkles className="h-4 w-4"/>} Gerar briefing SEO
      </button>
      {ready && <button type="button" onClick={createArticle} disabled={busy} className="inline-flex items-center gap-2 rounded-lg border border-primary px-4 py-2.5 text-sm font-semibold text-primary disabled:opacity-50">
        <FileText className="h-4 w-4"/> Gerar artigo completo <ArrowRight className="h-4 w-4"/>
      </button>}
    </div>
    {status && <p role="status" aria-live="polite" className="mt-3 text-sm text-ink-muted">{status}</p>}
    {brief && <div className="mt-4 rounded-lg border border-border bg-elev p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink"><CheckCircle2 className="h-4 w-4 text-emerald-600"/> Briefing SEO pronto para revisão</div>
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words font-sans text-sm leading-6 text-ink">{brief}</pre>
      <p className="mt-3 text-xs text-ink-faint">Palavras-chave e estrutura são sugestões geradas por IA, não métricas verificadas de ferramentas de busca.</p>
    </div>}
  </section>;
}
