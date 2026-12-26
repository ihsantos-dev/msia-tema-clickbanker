import React, { useState, useRef } from 'react';
import {
  Download, Upload, FileArchive, CheckCircle2, AlertTriangle, Loader2, X, Info, FileText, Image as ImageIcon,
} from 'lucide-react';
import { triggerToast } from './CmsToaster';

type PreviewItem = { name: string; size: number; exists: boolean; status?: 'created' | 'skipped' | 'overwritten' | 'error'; error?: string };
type PreviewResult = {
  manifest?: any;
  posts: PreviewItem[];
  images: PreviewItem[];
  tables?: Record<string, { total?: number; existing?: number; created?: number; overwritten?: number; skipped?: number }>;
  total_size: number;
  applied?: boolean;
  note?: string;
};

function fmtBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

export default function BackupManager({ siteName }: { siteName: string }) {
  // Export state
  const [exporting, setExporting] = useState(false);

  // Import state
  const fileRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [conflictPolicy, setConflictPolicy] = useState<'skip' | 'overwrite'>('skip');

  async function handleExport() {
    const confirmed = window.confirm('Este backup contém dados pessoais, incluindo e-mails de inscritos e histórico operacional. O arquivo será baixado apenas para este dispositivo. Guarde-o em local privado. Deseja continuar?');
    if (!confirmed) return;
    setExporting(true);
    try {
      const res = await fetch(`/api/admin/export?site=${encodeURIComponent(siteName)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const rowsCount = res.headers.get('X-Database-Rows') || '?';
      const mediaCount = res.headers.get('X-Media-Count') || '?';
      // Trigger download
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const cd = res.headers.get('Content-Disposition') || '';
      const fnameMatch = cd.match(/filename="([^"]+)"/);
      a.download = fnameMatch?.[1] || `msia-export.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      triggerToast(`Backup D1 exportado: ${rowsCount} registros. Mídia não incluída.`, 'success');
    } catch (err: any) {
      triggerToast(`Erro: ${err.message || err}`, 'error');
    } finally {
      setExporting(false);
    }
  }

  async function handleFilePicked(file: File | null) {
    setSelectedFile(file);
    setPreview(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.zip')) {
      triggerToast('Selecione um arquivo .zip', 'error');
      return;
    }
    setPreviewing(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('mode', 'preview');
      const res = await fetch('/api/admin/import', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const data: PreviewResult = await res.json();
      setPreview(data);
    } catch (err: any) {
      triggerToast(`Erro na leitura: ${err.message || err}`, 'error');
      setSelectedFile(null);
    } finally {
      setPreviewing(false);
    }
  }

  async function handleApplyImport() {
    if (!selectedFile || !preview) return;
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('mode', 'apply');
      fd.append('conflict', conflictPolicy);
      const res = await fetch('/api/admin/import', { method: 'POST', body: fd });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `HTTP ${res.status}`);
      }
      const data: PreviewResult = await res.json();
      setPreview(data);
      const tableStats = Object.values(data.tables || {});
      const applied = tableStats.reduce((n, x) => n + (x.applied || 0), 0) + [...data.posts, ...data.images].filter(x => x.status === 'created' || x.status === 'overwritten').length;
      const skipped = tableStats.reduce((n, x) => n + (x.skipped || 0), 0) + [...data.posts, ...data.images].filter(x => x.status === 'skipped').length;
      const errors = [...data.posts, ...data.images].filter(x => x.status === 'error').length;
      const msg = [
        applied > 0 && `${applied} aplicados`,
        skipped > 0 && `${skipped} pulados`,
        errors > 0 && `${errors} erros`,
      ].filter(Boolean).join(' · ');
      triggerToast(`Import concluído: ${msg}`, errors > 0 ? 'error' : 'success');
    } catch (err: any) {
      triggerToast(`Erro no import: ${err.message || err}`, 'error');
    } finally {
      setImporting(false);
    }
  }

  function reset() {
    setSelectedFile(null);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = '';
  }

  const conflictsCount = preview ? Object.values(preview.tables || {}).reduce((n, x) => n + (x.existing || 0), 0) + preview.posts.filter(p => p.exists).length + preview.images.filter(p => p.exists).length : 0;

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Header */}
      <div className="bg-surface border border-border rounded-lg p-6 shadow-sm">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 bg-amber-100 rounded-md flex items-center justify-center shrink-0">
            <FileArchive className="w-6 h-6 text-amber-700" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-ink tracking-tight" style={{ letterSpacing: '-0.02em' }}>
              Backup completo
            </h1>
            <p className="text-sm text-ink-muted mt-1 leading-relaxed">
              O ZIP inclui os dados operacionais do D1 (produtos, afiliados, landing pages, inscritos, sequências, configurações, redirecionamentos, cliques e artigos). Imagens e arquivos de mídia não são incluídos. Segredos do Cloudflare e limites temporários de login/inscrição ficam de fora.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* EXPORT */}
        <div className="bg-surface border border-border rounded-lg p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-emerald-100 rounded-lg flex items-center justify-center">
              <Download className="w-5 h-5 text-emerald-700" />
            </div>
            <h2 className="font-bold text-ink">Exportar</h2>
          </div>
          <p className="text-sm text-ink-muted mb-5 leading-relaxed">
            Baixa um ZIP somente com os registros D1, sem exportar senhas ou tokens. Imagens externas e arquivos estáticos não são incluídos.
          </p>
          <button
            onClick={handleExport}
            disabled={exporting}
            className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold py-3 rounded-md flex items-center justify-center gap-2 transition-colors"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" aria-hidden="true" />}
            Baixar export.zip
          </button>
          <div className="mt-4 p-3 bg-elev border border-border rounded-lg text-[11px] text-ink-muted leading-relaxed">
            <Info className="w-3 h-3 inline-block mr-1" />
            Contém dados pessoais de inscritos. Segredos conhecidos são removidos; credenciais do Cloudflare não são exportadas. Guarde o ZIP em local privado. Se os limites forem excedidos, a exportação falha sem omitir itens silenciosamente.
          </div>
        </div>

        {/* IMPORT */}
        <div className="bg-surface border border-border rounded-lg p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 bg-amber-100 rounded-lg flex items-center justify-center">
              <Upload className="w-5 h-5 text-amber-700" />
            </div>
            <h2 className="font-bold text-ink">Importar</h2>
          </div>
          <p className="text-sm text-ink-muted mb-5 leading-relaxed">
            Restaure um backup D1-only v4. Backups antigos que dependem de arquivos de mídia (não incluídos) não podem ser restaurados neste modo.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept=".zip"
            className="hidden"
            onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
          />
          {!selectedFile ? (
            <button
              onClick={() => fileRef.current?.click()}
              disabled={previewing}
              className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 rounded-md flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
Selecionar .zip
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
              <div className="flex items-center gap-2 min-w-0">
                <FileArchive className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-mono text-xs text-ink truncate">{selectedFile.name}</span>
                <span className="text-[10px] text-ink-faint shrink-0">({fmtBytes(selectedFile.size)})</span>
              </div>
              <button onClick={reset} className="text-ink-faint hover:text-red-600 shrink-0">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* PREVIEW */}
      {(previewing || preview) && (
        <div className="bg-surface border border-border rounded-lg p-6 shadow-sm">
          {previewing ? (
            <div className="flex items-center justify-center py-12 text-ink-muted gap-3">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-sm">Lendo zip…</span>
            </div>
          ) : preview && (
            <>
              <div className="flex items-start justify-between mb-4 flex-wrap gap-3">
                <div>
                  <h2 className="text-lg font-bold text-ink">
                    {preview.applied ? 'Importação concluída' : 'Preview do import'}
                  </h2>
                  {preview.manifest && (
                    <p className="text-xs text-ink-muted mt-1 font-mono">
                      formato: <span className="text-ink">v{preview.manifest.version || '?'}</span>
                      {' · '}exportado em: <span className="text-ink">{preview.manifest.exportedAt?.slice(0, 10) || '?'}</span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-4 text-sm">
                  <span><strong className="text-ink">{Object.values(preview.tables || {}).reduce((n, x) => n + (x.total || 0), 0)}</strong> <span className="text-ink-muted">registros D1</span></span>
                  <span><strong className="text-ink">{preview.images.length}</strong> <span className="text-ink-muted">arquivos R2</span></span>
                  <span className="text-ink-faint">{fmtBytes(preview.total_size)}</span>
                </div>
              </div>

              {conflictsCount > 0 && !preview.applied && (
                <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-md">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm font-bold text-amber-900 mb-2">
                        {conflictsCount} arquivo(s) já existem no site
                      </p>
                      <div className="flex gap-2 flex-wrap">
                        <button
                          onClick={() => setConflictPolicy('skip')}
                          className={`px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors ${
                            conflictPolicy === 'skip'
                              ? 'bg-amber-700 text-white'
                              : 'bg-surface text-ink border border-border hover:border-amber-300'
                          }`}
                        >
                          Pular conflitos (default)
                        </button>
                        <button
                          onClick={() => setConflictPolicy('overwrite')}
                          className={`px-3 py-2.5 min-h-[44px] text-xs font-bold rounded-lg transition-colors ${
                            conflictPolicy === 'overwrite'
                              ? 'bg-red-700 text-white'
                              : 'bg-surface text-ink border border-border hover:border-red-300'
                          }`}
                        >
                          Sobrescrever todos
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Tabelas */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {preview.manifest?.version === 2 ? <FileTable title="Artigos" icon={FileText} items={preview.posts} /> : <TableSummary tables={preview.tables || {}} applied={!!preview.applied} />}
                <FileTable title="Mídia (não incluída no backup D1)" icon={ImageIcon} items={preview.images} />
              </div>
              {preview.note && <p className="mt-4 text-xs text-amber-700">{preview.note}</p>}

              {!preview.applied && (
                <div className="mt-6 flex items-center justify-end gap-3">
                  <button onClick={reset} className="px-4 py-2.5 min-h-[44px] text-sm font-bold text-ink-muted hover:text-ink">
                    Cancelar
                  </button>
                  <button
                    onClick={handleApplyImport}
                    disabled={importing || !selectedFile || !preview}
                    className="bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white font-bold px-6 py-2.5 rounded-md flex items-center gap-2"
                  >
                    {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
                    {importing ? 'Importando…' : 'Aplicar import'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TableSummary({ tables, applied }: { tables: NonNullable<PreviewResult['tables']>; applied: boolean }) {
  const labels: Record<string, string> = { products: 'Produtos', affiliate_products: 'Produtos afiliados', landing_pages: 'Landing pages', subscribers: 'Inscritos', email_sequence_sends: 'Histórico de e-mails', app_settings: 'Configurações', redirects: 'Redirecionamentos', clicks: 'Cliques', blog_posts: 'Artigos' };
  const entries = Object.entries(tables);
  return (
    <div className="bg-elev border border-border rounded-md overflow-hidden">
      <div className="px-4 py-2.5 min-h-[44px] bg-elev border-b border-border flex items-center gap-2">
        <FileText className="w-3.5 h-3.5 text-ink-muted" />
        <span className="text-xs font-bold text-ink uppercase tracking-wider">Banco D1</span>
        <span className="text-xs text-ink-faint ml-auto">{entries.length} tabelas</span>
      </div>
      <ul className="divide-y divide-slate-200">
        {entries.map(([key, item]) => (
          <li key={key} className="px-4 py-2.5 min-h-[44px] text-xs flex items-center gap-2">
            <span className="text-ink flex-1">{labels[key] || key}</span>
            <span className="text-ink-faint">{item.total || 0} no backup</span>
            {applied ? <span className="font-semibold text-emerald-700">{item.applied || 0} aplicados · {item.skipped || 0} pulados</span> : <span className="text-amber-700">{item.existing || 0} registros no destino</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function FileTable({ title, icon: Icon, items }: { title: string; icon: React.ElementType; items: PreviewItem[] }) {
  if (items.length === 0) {
    return (
      <div className="bg-elev border border-border rounded-md p-4 text-center text-sm text-ink-faint">
        <Icon className="w-5 h-5 inline-block mr-2 opacity-50" /> Sem {title.toLowerCase()}
      </div>
    );
  }
  return (
    <div className="bg-elev border border-border rounded-md overflow-hidden">
      <div className="px-4 py-2.5 min-h-[44px] bg-elev border-b border-border flex items-center gap-2">
        <Icon className="w-3.5 h-3.5 text-ink-muted" />
        <span className="text-xs font-bold text-ink uppercase tracking-wider">{title}</span>
        <span className="text-xs text-ink-faint ml-auto">{items.length}</span>
      </div>
      <ul className="max-h-72 overflow-y-auto divide-y divide-slate-200">
        {items.map((item) => (
          <li key={item.name} className="px-4 py-2.5 min-h-[44px] text-xs flex items-center gap-2">
            <StatusBadge item={item} />
            <span className="font-mono text-ink truncate flex-1" title={item.name}>{item.name}</span>
            <span className="text-ink-faint shrink-0 text-[10px]">{fmtBytes(item.size)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusBadge({ item }: { item: PreviewItem }) {
  if (item.status === 'created') return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-green-100 text-green-800 shrink-0">novo</span>;
  if (item.status === 'overwritten') return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">sobrescrito</span>;
  if (item.status === 'skipped') return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-elev text-ink-muted shrink-0">pulado</span>;
  if (item.status === 'error') return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-100 text-red-800 shrink-0" title={item.error}>erro</span>;
  if (item.exists) return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">existe</span>;
  return <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 shrink-0">novo</span>;
}
