import { useEffect, useState } from 'react';
import { Save, Loader2, AlertCircle, CheckCircle, DollarSign } from 'lucide-react';
import { triggerToast } from '../../components/admin/CmsToaster';

export default function SettingsAdSense() {
  const [publisherId, setPublisherId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch('/api/admin/editor-data?type=adsense', { cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Não foi possível carregar o AdSense.');
        setPublisherId(data.publisherId || '');
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true); setSaved(false); setError('');
    try {
      const response = await fetch('/api/admin/editor-data', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'adsense', data: { publisherId: publisherId.trim() } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Não foi possível salvar.');
      setSaved(true); triggerToast('Publisher ID salvo no D1.', 'success', 100);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: any) {
      setError(err.message); triggerToast(err.message, 'error');
    } finally { setSaving(false); }
  };

  const isValid = publisherId === '' || /^ca-pub-[0-9]{8,30}$/.test(publisherId.trim());
  if (loading) return <div className="flex items-center justify-center rounded-3xl border border-slate-200 bg-white p-20 text-slate-500"><Loader2 className="mr-3 h-6 w-6 animate-spin" />Carregando configuração...</div>;

  return (
    <div className="max-w-2xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-3 flex items-center gap-2"><DollarSign className="h-5 w-5 text-violet-600" /><h3 className="font-bold text-slate-800">Publisher ID</h3></div>
        <p className="mb-4 text-sm text-slate-500">Informe o identificador do editor no formato ca-pub- seguido de números.</p>
        <label className="mb-2 ml-1 block text-sm font-bold uppercase tracking-wider text-slate-500">Google AdSense Publisher ID</label>
        <input type="text" value={publisherId} onChange={e => setPublisherId(e.target.value)} placeholder="ca-pub-XXXXXXXXXXXXXXXX" className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm text-slate-800" />
        {publisherId && !isValid && <p className="mt-2 text-xs text-amber-700">O ID deve seguir o formato ca-pub- seguido de números.</p>}
      </div>
      {error && <div className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      <button onClick={handleSave} disabled={saving || !isValid} className="flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 text-sm font-bold text-white disabled:opacity-50">
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : saved ? <CheckCircle className="h-4 w-4" /> : <Save className="h-4 w-4" />}
        {saving ? 'Salvando...' : saved ? 'Salvo!' : 'Salvar configuração'}
      </button>
      <p className="text-xs text-slate-500">O ID é salvo no D1 e aplicado dinamicamente ao cabeçalho das páginas. Nenhuma chave privada é necessária aqui.</p>
    </div>
  );
}
