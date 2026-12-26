import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle, Loader2, Cpu, ExternalLink } from 'lucide-react';

type Status = { configured: boolean; model: string };

export default function SettingsAI() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/plugins/ai/status', { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Não foi possível consultar o Workers AI.');
        setStatus(data);
      })
      .catch(err => setError(err.message || 'Falha ao consultar a configuração.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="max-w-2xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <div className="rounded-xl bg-violet-100 p-3 text-violet-700"><Cpu className="h-6 w-6" /></div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Cloudflare Workers AI</h2>
            <p className="text-sm text-slate-500">Geração de artigos integrada ao editor do ClickBanker.</p>
          </div>
        </div>
        {loading ? (
          <div className="flex items-center gap-2 py-4 text-slate-500"><Loader2 className="h-5 w-5 animate-spin" /> Verificando configuração...</div>
        ) : error ? (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle className="h-5 w-5 shrink-0" />{error}</div>
        ) : (
          <div className={`flex items-center gap-2 rounded-xl border p-4 text-sm font-semibold ${status?.configured ? 'border-green-200 bg-green-50 text-green-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
            {status?.configured ? <CheckCircle className="h-5 w-5" /> : <AlertCircle className="h-5 w-5" />}
            {status?.configured ? 'Binding Workers AI detectado no ambiente.' : 'Binding Workers AI não encontrado neste ambiente.'}
          </div>
        )}
        {status?.configured && (
          <div className="mt-4 rounded-xl bg-slate-50 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Modelo configurado</p>
            <code className="mt-1 block break-all text-sm text-slate-800">{status.model}</code>
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5">
        <h3 className="font-bold text-blue-900">Como funciona</h3>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-blue-900">
          <li>A geração usa o binding AI da Cloudflare, sem chave OpenAI ou Gemini neste painel.</li>
          <li>Os textos gerados são abertos como rascunhos para revisão antes de salvar ou publicar.</li>
          <li>O modelo é definido pela variável AI_TEXT_MODEL no arquivo de configuração do Worker.</li>
          <li>O uso está sujeito às cotas e condições vigentes da Cloudflare Workers AI.</li>
        </ul>
        <a href="https://developers.cloudflare.com/workers-ai/" target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">
          Documentação oficial <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        As antigas opções de API Key de OpenAI, Gemini e Pexels foram removidas desta tela. Nenhuma credencial é salva no GitHub ou no banco D1 por este componente.
      </div>
    </div>
  );
}
