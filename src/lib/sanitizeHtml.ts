const ALLOWED_TAGS = new Set([
  'p','br','hr','h1','h2','h3','h4','h5','h6','blockquote','pre','code',
  'ul','ol','li','strong','b','em','i','u','s','del','sub','sup','span','div',
  'figure','figcaption','a','img','table','thead','tbody','tfoot','tr','th','td',
  'caption'
]);
const DROP_CONTENT_TAGS = new Set([
  'script','style','iframe','object','embed','applet','svg','math','template',
  'noscript','noembed','noframes','frame','frameset','form','input','button',
  'textarea','select','option','video','audio','source','track','link','meta',
  'base','head'
]);

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  })[char] || char);
}

function safeHref(value: string): string {
  const candidate = value.trim();
  if (!candidate || /[\u0000-\u0020\\]/.test(candidate) || candidate.startsWith('//')) return '';
  if (/^(?:#|\/|\.\/|\.\.\/)/.test(candidate)) return candidate;
  try {
    const url = new URL(candidate);
    if (!['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol)) return '';
    if (url.username || url.password) return '';
    return candidate;
  } catch { return ''; }
}

function safeImageSrc(value: string): string {
  const candidate = value.trim();
  if (!candidate || /[\\u0000-\\u0020\\\\]/.test(candidate) || candidate.startsWith('//')) return '';
  if (candidate.startsWith('/')) {
    if (candidate.startsWith('/media/') || candidate.split(/[?#]/, 1)[0].split('/').some(part => part === '..')) return '';
    return candidate;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return '';
    return candidate;
  } catch { return ''; }
}

/**
 * HTML5 parser-backed allowlist sanitizer. Cloudflare Workers provides HTMLRewriter;
 * on local Node runtimes without it, fail closed by rendering the input as text.
 */
export async function sanitizeHtml(input: string): Promise<string> {
  if (!input) return '';
  if (typeof HTMLRewriter === 'undefined') return escapeHtml(input);

  try {
    const transformed = new HTMLRewriter()
      .on('*', {
        element(element: any) {
          const tag = String(element.tagName || '').toLowerCase();
          if (DROP_CONTENT_TAGS.has(tag) || element.namespaceURI && !String(element.namespaceURI).includes('xhtml')) {
            element.remove();
            return;
          }
          if (!ALLOWED_TAGS.has(tag)) {
            element.removeAndKeepContent();
            return;
          }

          const attrs = new Map<string, string>(Array.from(element.attributes as Iterable<[string, string]>));
          for (const [name] of attrs) element.removeAttribute(name);

          if (tag === 'a') {
            const href = safeHref(attrs.get('href') || '');
            if (href) element.setAttribute('href', href);
            const title = attrs.get('title');
            if (title) element.setAttribute('title', title.slice(0, 300));
            if (attrs.get('target') === '_blank') {
              element.setAttribute('target', '_blank');
              element.setAttribute('rel', 'noopener noreferrer');
            }
          } else if (tag === 'img') {
            const src = safeImageSrc(attrs.get('src') || '');
            if (!src) {
              element.remove();
              return;
            }
            element.setAttribute('src', src);
            element.setAttribute('alt', (attrs.get('alt') || '').slice(0, 500));
            const title = attrs.get('title');
            if (title) element.setAttribute('title', title.slice(0, 300));
            for (const name of ['width', 'height']) {
              const value = attrs.get(name) || '';
              if (/^\d{1,4}$/.test(value) && Number(value) <= 2000) element.setAttribute(name, value);
            }
            element.setAttribute('loading', 'lazy');
            element.setAttribute('decoding', 'async');
          } else if (tag === 'td' || tag === 'th') {
            for (const name of ['colspan', 'rowspan']) {
              const value = attrs.get(name) || '';
              if (/^\d{1,2}$/.test(value) && Number(value) >= 1 && Number(value) <= 20) element.setAttribute(name, value);
            }
          }
        },
        comments(comment: any) { comment.remove(); }
      })
      .transform(new Response(input));
    return await transformed.text();
  } catch {
    return escapeHtml(input);
  }
}
