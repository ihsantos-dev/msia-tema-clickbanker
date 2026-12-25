/**
 * SettingsGSC.tsx — Plugin Google Search Console (Walker)
 *
 * Configura Search Console sem versionar credenciais privadas.
 */

import { useState, useEffect } from 'react';
import { Save, Loader2, AlertCircle, CheckCircle, ExternalLink } from 'lucide-react';
import { triggerToast } from '../../components/admin/CmsToaster';

export default function SettingsGSC() {
    const [verificationTag, setVerificationTag] = useState('');
    const [siteUrl, setSiteUrl] = useState('');
    const [serviceAccountConfigured, setServiceAccountConfigured] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        fetch('/api/admin/plugins/search-console/settings', { cache: 'no-store' })
            .then(async response => {
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Não foi possível carregar as configurações.');
                setVerificationTag(data.verificationTag || '');
                setSiteUrl(data.siteUrl || '');
                setServiceAccountConfigured(data.serviceAccountConfigured === true);
            })
            .catch(err => setError(err.message))
            .finally(() => setLoading(false));
    }, []);

    const handleSave = async () => {
        setSaving(true); setSaved(false); setError('');
        triggerToast('Salvando configurações do Search Console...', 'progress', 30);
        try {
            const response = await fetch('/api/admin/plugins/search-console/settings', {
                method: 'PUT', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ verificationTag: verificationTag.trim(), siteUrl: siteUrl.trim() }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Não foi possível salvar.');
            setServiceAccountConfigured(data.serviceAccountConfigured === true);
            setSaved(true);
            triggerToast('Configurações do Search Console salvas no D1.', 'success', 100);
            setTimeout(() => setSaved(false), 3000);
        } catch (err: any) {
            setError(err.message);
            triggerToast(`Erro: ${err.message}`, 'error');
        } finally { setSaving(false); }
    };

    const handleTest = async () => {
        if (!serviceAccountConfigured) {
            setTestResult({ ok: false, message: 'Configure primeiro o Secret GSC_SERVICE_ACCOUNT_JSON na Cloudflare.' });
            return;
        }
        if (!siteUrl.trim()) {
            setTestResult({ ok: false, message: 'Informe e salve a URL do site.' });
            return;
        }
        setTesting(true); setTestResult(null);
        try {
            const res = await fetch('/api/admin/plugins/search-console/test-connection', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ siteUrl: siteUrl.trim() }),
            });
            const data = await res.json();
            setTestResult({ ok: data.success, message: data.message });
        } catch {
            setTestResult({ ok: false, message: 'Erro de rede — verifique a conexão com o servidor.' });
        } finally { setTesting(false); }
    };

    const inputClass = 'w-full bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium text-slate-800 focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 transition-all shadow-sm';
    const labelClass = 'block text-sm font-bold text-slate-500 uppercase tracking-wider mb-2 ml-1';

    if (loading) return (
        <div className="flex flex-col items-center justify-center p-20 text-slate-400 bg-white rounded-3xl border border-slate-200">
            <Loader2 className="w-8 h-8 animate-spin mb-4 text-violet-500" />
            <p className="font-medium animate-pulse">Carregando configurações...</p>
        </div>
    );

    if (error) return (
        <div className="bg-red-50 text-red-700 p-8 rounded-3xl border border-red-200 flex gap-4 items-start">
            <AlertCircle className="w-8 h-8 shrink-0" />
            <div><h3 className="text-xl font-bold mb-2">Erro de Leitura</h3><p>{error}</p></div>
        </div>
    );

    const isConfigured = !!(siteUrl && serviceAccountConfigured);

    return (
        <div className="max-w-2xl space-y-6">

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex gap-3">
                <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                    <p className="font-bold text-emerald-800 text-sm">Credenciais protegidas</p>
                    <p className="text-emerald-700 text-xs mt-0.5 leading-relaxed">
                        A chave privada do Google não é salva no GitHub nem no arquivo pluginsConfig.json. Ela deve ser configurada como Secret da Cloudflare: <code className="font-mono">GSC_SERVICE_ACCOUNT_JSON</code>.
                    </p>
                </div>
            </div>

            {/* Passo 1: Verificação */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-center gap-2 mb-4">
                    <span className="w-6 h-6 bg-violet-100 text-violet-700 rounded-full flex items-center justify-center text-xs font-bold shrink-0">1</span>
                    <h3 className="font-bold text-slate-800">Verificação de Propriedade</h3>
                </div>
                <p className="text-sm text-slate-500 mb-4 leading-relaxed">
                    No Search Console, vá em <strong>Configurações → Verificação de propriedade → Tag HTML</strong> e copie a tag <code className="bg-slate-100 px-1 rounded font-mono text-xs">&lt;meta name="google-site-verification" ...&gt;</code>.
                </p>
                <label className={labelClass}>Meta Tag de Verificação</label>
                <input
                    type="text"
                    value={verificationTag}
                    onChange={e => setVerificationTag(e.target.value)}
                    placeholder='<meta name="google-site-verification" content="XXXXX" />'
                    className={`${inputClass} font-mono text-xs`}
                />
                <p className="text-xs text-slate-400 mt-1 ml-1">Cole a tag inteira ou apenas o valor do atributo content.</p>
            </div>

            {/* Passo 2: URL do site */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-center gap-2 mb-4">
                    <span className="w-6 h-6 bg-violet-100 text-violet-700 rounded-full flex items-center justify-center text-xs font-bold shrink-0">2</span>
                    <h3 className="font-bold text-slate-800">URL da Propriedade</h3>
                </div>
                <label className={labelClass}>URL do Site no Search Console</label>
                <input
                    type="url"
                    value={siteUrl}
                    onChange={e => { setSiteUrl(e.target.value); setTestResult(null); }}
                    placeholder="https://seusite.com.br"
                    className={inputClass}
                />
                <p className="text-xs text-slate-400 mt-1 ml-1">
                    Deve ser exatamente como aparece no Search Console (com ou sem www, com ou sem barra final).
                </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
                <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-slate-800">Credencial do Google (Secret Cloudflare)</h3>
                    <a href="https://console.cloud.google.com/iam-admin/serviceaccounts" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs text-violet-600 hover:underline">
                        Google Cloud Console <ExternalLink className="w-3 h-3" />
                    </a>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed mb-3">
                    Baixe a chave JSON do Service Account, depois configure o conteúdo completo como Secret <code className="font-mono">GSC_SERVICE_ACCOUNT_JSON</code> no Worker Cloudflare. Adicione o e-mail do Service Account à propriedade do Search Console com permissão de leitura.
                </p>
                <div className={`rounded-xl p-3 text-sm font-semibold ${serviceAccountConfigured ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-800'}`}>
                    {serviceAccountConfigured ? '● Secret detectado no Worker' : '○ Secret ainda não configurado no Worker'}
                </div>
                <p className="text-xs text-slate-500 mt-3">
                    Comando para configurar: <code className="font-mono">wrangler secret put GSC_SERVICE_ACCOUNT_JSON</code>. A chave permanece fora do código e do banco de dados.
                </p>
            </div>

            {/* Resultado do teste */}
            {testResult && (
                <div className={`p-4 rounded-xl border flex items-start gap-3 text-sm ${testResult.ok ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                    {testResult.ok
                        ? <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
                    {testResult.message}
                </div>
            )}

            {error && (
                <div className="p-4 bg-red-50 text-red-700 border-l-4 border-red-500 text-sm font-medium rounded-r-xl flex gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />{error}
                </div>
            )}

            {/* Status */}
            <div className="bg-slate-50 rounded-2xl border border-slate-200 p-4">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Status atual</p>
                <div className="space-y-2 text-sm">
                    {[
                        { label: 'Verificação', value: verificationTag ? '● Configurada' : '○ Não configurada', ok: !!verificationTag },
                        { label: 'URL do site', value: siteUrl || '○ Não informada', ok: !!siteUrl },
                        { label: 'Service Account', value: serviceAccountConfigured ? '● Secret configurado' : '○ Não configurado', ok: serviceAccountConfigured },
                    ].map(row => (
                        <div key={row.label} className="flex justify-between">
                            <span className="text-slate-500">{row.label}</span>
                            <span className={row.ok ? 'text-green-600 font-semibold' : 'text-red-500 font-semibold'}>{row.value}</span>
                        </div>
                    ))}
                </div>
            </div>

            {/* Botões */}
            <div className="flex gap-3">
                <button
                    type="button"
                    onClick={handleTest}
                    disabled={testing || !serviceAccountConfigured || !siteUrl.trim()}
                    className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
                >
                    {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : '🔌'}
                    {testing ? 'Testando...' : 'Testar Conexão'}
                </button>
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white px-6 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all shadow-sm shadow-violet-600/20"
                >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <CheckCircle className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                    {saving ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar Configurações'}
                </button>
            </div>
        </div>
    );
}
