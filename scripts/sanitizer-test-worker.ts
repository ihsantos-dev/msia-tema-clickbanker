import { sanitizeHtml } from '../src/lib/sanitizeHtml';

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const html = await request.text();
    return new Response(await sanitizeHtml(html), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
};
