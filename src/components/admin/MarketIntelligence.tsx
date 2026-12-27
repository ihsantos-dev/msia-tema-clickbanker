import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ExternalLink, RefreshCw, Search, TrendingUp } from 'lucide-react';

type Trend = { title: string; traffic: string | null; publishedAt: string | null; url: string | null };
type Result = { source: string; region: string; fetchedAt: string; trends: Trend[]; notice: string };
const regions = [{ value: 'BR', label: 'Brasil' }, { value: 'US', label: 'Estados Unidos' }, { value: 'GB', label: 'Reino Unido' }, { value: 'CA', label: 'Canadá' }, { value: 'AU', label: 'Austrália' }, { value: 'IN', label: 'Índia' }];

export default function MarketIntelligence() {
  const [region, setRegion] = useState('BR');
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (selectedRegion: string) => {
    setLoading(true); setError('');
    try {
      const response = await fetch(`/api/admin/market-trends?region=${encodeURIComponent(selectedRegion)}`, { headers: { Accept: 'application/json' } });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Não foi possível carregar as tendências.');
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao consultar tendências.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(region); }, [load, region]);

  return <div className="space-y-6">
    <section className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div className="flex items-center gap-2"><Activity className="h-5 w-5 text-primary" /><h2 className="font-semibold text-ink">Radar de tendências públicas</h2></div>
      <p className="text-sm text-ink-muted">Veja assuntos que estão ganhando atenção em diferentes países. Use-os como ponto de partida para investigar mercados, produtos e necessidades do público.</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-sm font-medium text-ink">Região
          <select value={region} onChange={event => setRegion(event.target.value)} className="mt-1 block min-w-48 rounded-lg border border-border bg-white px-3 py-2.5 text-sm">
            {regions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
        <button type="button" disabled={loading} onClick={() => void load(region)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />{loading ? 'Consultando...' : 'Atualizar tendências'}
        </button>
      </div>
      <p className="text-xs text-ink-faint">Fonte gratuita: Google Trends — Trending Now (RSS). A consulta não exige cadastro nem chave de API.</p>
    </section>

    <section className="space-y-3">
      <div><h2 className="text-lg font-semibold text-ink">Catálogos de produtos que poderemos conectar</h2>
        <p className="text-sm text-ink-muted">O Radar começa sem exigir cadastro. Para exibir ofertas reais, cada plataforma precisa permitir acesso público ou autorizar uma integração. Nenhum produto abaixo é apresentado como oferta verificada enquanto não houver consulta ao catálogo.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <article className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">ClickBank</h3><span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Marketplace exige login</span></div>
          <p className="text-sm text-ink-muted">O Marketplace de afiliados é acessado dentro da conta. A API oficial de produtos documentada é voltada aos produtos da conta do vendedor; não substitui uma API pública de busca de ofertas para afiliados.</p>
          <a href="https://www.clickbank.com/view-marketplace/" target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Conhecer o Marketplace ↗</a>
        </article>
        <article className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">Hotmart</h3><span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Área de afiliados</span></div>
          <p className="text-sm text-ink-muted">O Mercado de Afiliação fica dentro da conta. As integrações via API exigem credenciais criadas na Hotmart e permissões adequadas.</p>
          <a href="https://app.hotmart.com" target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Acessar Hotmart ↗</a>
        </article>
        <article className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">Digistore24</h3><span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">Acesso à conta</span></div>
          <p className="text-sm text-ink-muted">O Marketplace é destinado a afiliados cadastrados. A API da conta requer uma chave própria; a documentação não indica uma API pública anônima de pesquisa de ofertas.</p>
          <a href="https://www.digistore24.com/" target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Conhecer Digistore24 ↗</a>
        </article>
        <article className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">Amazon Brasil</h3><span className="rounded-full bg-amber-50 px-2 py-1 text-xs text-amber-800">API com aprovação</span></div>
          <p className="text-sm text-ink-muted">A consulta estruturada de produtos usa a Product Advertising API, que depende de conta Amazon Associados elegível, credenciais e tag de parceiro.</p>
          <a href="https://associados.amazon.com.br/" target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Programa de Associados ↗</a>
        </article>
        <article className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="flex items-center justify-between gap-2"><h3 className="font-semibold text-ink">eBay</h3><span className="rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-800">API gratuita com cadastro</span></div>
          <p className="text-sm text-ink-muted">A Browse API permite pesquisar anúncios, mas requer credenciais de desenvolvedor e token OAuth. É fonte de produtos físicos, não uma rede de infoprodutos.</p>
          <a href="https://developer.ebay.com/" target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-primary hover:underline">Portal de desenvolvedores ↗</a>
        </article>
      </div>
      <p className="rounded-lg bg-elev p-3 text-xs leading-relaxed text-ink-muted">Estado atual: nenhuma dessas contas está conectada neste painel. Não pediremos cadastro ou chaves agora. Primeiro vamos aproveitar fontes públicas para identificar mercados; a conexão de catálogos será opcional e só será necessária para validar ofertas, comissões e links de afiliado.</p>
    </section>

    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {loading && !result && <div className="rounded-xl border border-border bg-surface p-8 text-center text-sm text-ink-muted">Carregando tendências públicas...</div>}

    {result && <>
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div><h2 className="text-lg font-semibold text-ink">Assuntos em alta — {regions.find(item => item.value === result.region)?.label || result.region}</h2><p className="text-xs text-ink-muted">{result.trends.length} tendências recebidas de {result.source}</p></div>
        <span className="text-xs text-ink-faint">Atualizado: {new Date(result.fetchedAt).toLocaleString('pt-BR')}</span>
      </section>
      <div className="grid gap-3 md:grid-cols-2">
        {result.trends.map((trend, index) => <article key={`${trend.title}-${index}`} className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-start gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-sm font-bold text-primary">{index + 1}</span><div className="min-w-0 flex-1"><h3 className="font-semibold text-ink">{trend.title}</h3>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">{trend.traffic && <span className="inline-flex items-center gap-1"><TrendingUp className="h-3.5 w-3.5" />Indicador do feed: {trend.traffic}</span>}{trend.publishedAt && <span>{new Date(trend.publishedAt).toLocaleString('pt-BR')}</span>}</div>
            {trend.url && <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2"><a href={trend.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Explorar no Google Trends <ExternalLink className="h-3 w-3" /></a><a href={`/admin/opportunities?niche=${encodeURIComponent(trend.title)}&region=${encodeURIComponent(result.region)}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"><Search className="h-3.5 w-3.5" />Investigar oportunidade</a></div>}
          </div></div>
        </article>)}
      </div>
      <p className="rounded-lg bg-elev p-3 text-xs leading-relaxed text-ink-muted">{result.notice} O campo de tráfego é o indicador aproximado informado pelo feed, não uma medição independente de volume de palavras-chave.</p>
    </>}
  </div>;
}
