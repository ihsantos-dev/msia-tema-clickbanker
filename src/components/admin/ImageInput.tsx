import React, { useState } from 'react';
import { AlertCircle, X } from 'lucide-react';

interface Props {
  value: string;
  onChange: (url: string) => void;
  folder?: string;
  fileSlug?: string;
  aspectRatio?: string;
  recommendedSize?: string;
  compact?: boolean;
}

export default function ImageInput({
  value,
  onChange,
  aspectRatio = '3/2',
  recommendedSize = '600×400px',
  compact = false,
}: Props) {
  const [error, setError] = useState('');
  const previewSrc = value || '';

  const handleClear = () => {
    onChange('');
    setError('');
  };

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        <label className="block text-[11px] font-bold text-ink-muted">URL da imagem</label>
        <input
          type="text"
          value={value}
          onChange={e => { onChange(e.target.value); setError(''); }}
          className="w-full bg-white border border-border rounded-lg px-3 py-2 text-xs font-mono focus:outline-none focus:border-primary"
          placeholder="https://exemplo.com/imagem.jpg"
        />
        {!compact && (
          <p className="text-[10px] text-ink-faint leading-relaxed">
            Upload desativado no modo sem R2. Informe uma URL HTTPS ou use uma imagem estática em /public. Tamanho recomendado: {recommendedSize}.
          </p>
        )}
      </div>

      {error && (
        <div className="p-2 bg-red-50 border border-red-200 rounded-md text-[11px] text-red-700 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
          <span>{error}</span>
        </div>
      )}

      {previewSrc && !error && (
        <div className="relative inline-block group">
          <div className="bg-elev border border-border rounded-md overflow-hidden" style={{ aspectRatio, width: '160px' }}>
            <img
              src={previewSrc}
              alt="Preview"
              className="w-full h-full object-cover"
              onError={() => setError('URL inválida ou imagem não carregou.')}
            />
          </div>
          <button
            type="button"
            onClick={handleClear}
            title="Remover"
            className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-red-500 hover:bg-red-600 text-white rounded-full flex items-center justify-center shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}
