import React, { useEffect, useState } from 'react';
import { Scale, Loader2, Copy, CheckCircle2 } from 'lucide-react';

type Product = { slug: string; name: string; category?: string; price?: string; active?: boolean };

export default function ProductComparisonAssistant() {
  const [products, setProducts] = useState<Product[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/admin/products', { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Não foi possível carregar os produtos.');
        setProducts((data.products || []).filter((p: Product) => p.active !== false));
      })
      .catch(error => setStatus(error instanceof Error ? error.message : 'Falha ao carregar produtos.'))
      .finally(() => setLoading(false));
  }, []);

  const toggle = (slug: string) => {
    setSelected(current => current.includes(slug)
      ? current.filter(item => item !== slug)
      : current.length < 5 ? [...current, slug] : current);
    setComparison('');
  };

  const compare = async () => {
    if (selected.length < 2) { setStatus('Selecione pelo menos dois produtos.'); return; }
    setBusy(true); setStatus('Analisando somente as informações cadastradas…'); setComparison('');
    try {
      const response = await fetch('/api/admin/products/compare', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slugs: selected }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || typeof data.comparison !== 'string') throw new Error(data.error || 'Falha na comparação.');
      setComparison(data.comparison);
      setStatus('Comparação pronta. Revise os dados antes de usar em conteúdo público.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Não foi possível comparar.');
    } finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(comparison); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setStatus('Não foi possível copiar automaticamente. Selecione o texto da comparação.'); }
  };

  if (loading) return <div className="rounded-xl border border-border bg-surface p-6 text-sm text-ink-muted">Carregando catálogo…</div>;

  return <section className="space-y-5">
    <div className="rounded-xl border border-border bg-surface p-5">
      <div className="flex items-center gap-2"><Scale className="h-5 w-5 text-primary"/><h2 className="font-semibold text-ink">Comparador inteligente de produtos</h2></div>
      <p className="mt-1 text-sm text-ink-muted">Selecione de 2 a 5 produtos ativos. A IA compara apenas os campos cadastrados no ClickBanker; não consulta preços ou avaliações externas e não inventa características.</p>
      {products.length < 2 ? <p className="mt-4 rounded-lg bg-elev p-3 text-sm text-ink-muted">Cadastre pelo menos dois produtos ativos em Produtos para usar o comparador.</p> :
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {products.map(product => <label key={product.slug} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 hover:bg-elev">
            <input type="checkbox" checked={selected.includes(product.slug)} onChange={() => toggle(product.slug)} disabled={!selected.includes(product.slug) && selected.length >= 5} className="mt-1"/>
            <span className="min-w-0"><span className="block text-sm font-semibold text-ink">{product.name}</span><span className="text-xs text-ink-muted">{product.category || 'Sem categoria'} · {product.price || 'Preço não informado'}</span></span>
          </label>)}
        </div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={compare} disabled={busy || selected.length < 2} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Scale className="h-4 w-4"/>} Comparar produtos ({selected.length}/5)
        </button>
        <span className="text-xs text-ink-faint">Workers AI · sem API externa paga</span>
      </div>
      {status && <p role="status" aria-live="polite" className="mt-3 text-sm text-ink-muted">{status}</p>}
    </div>
    {comparison && <div className="rounded-xl border border-border bg-surface p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-ink">Resultado da comparação</h3><button type="button" onClick={copy} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-ink"><Copy className="h-3.5 w-3.5"/>{copied ? 'Copiado' : 'Copiar Markdown'}</button></div>
      <div className="whitespace-pre-wrap break-words text-sm leading-7 text-ink">{comparison}</div>
      <p className="mt-4 flex items-start gap-2 text-xs text-ink-muted"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"/> A comparação é um apoio editorial. Confirme preços, condições e informações comerciais diretamente com o fornecedor antes de publicar.</p>
    </div>}
  </section>;
}
