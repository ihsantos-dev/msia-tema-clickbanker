/**
 * Permite imagens servidas pelo próprio site (/public) ou URLs HTTPS públicas.
 * Bloqueia o antigo armazenamento /media, caminhos ambíguos, credenciais e esquemas não HTTPS.
 */
export function isSafeImageSource(value: unknown): value is string {
  if (value === undefined || value === '') return true;
  if (typeof value !== 'string' || value.length > 2048) return false;
  const candidate = value.trim();
  if (!candidate || /[\u0000-\u0020\\]/.test(candidate) || candidate.startsWith('//')) return false;
  if (candidate.startsWith('/')) {
    const path = candidate.split(/[?#]/, 1)[0];
    return !path.startsWith('/media/') && !path.split('/').some(part => part === '..');
  }
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password;
  } catch { return false; }
}
