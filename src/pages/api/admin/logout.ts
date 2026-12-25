import type { APIRoute } from 'astro';

export const prerender = false;
const COOKIE_NAME = 'admin_session';
function redirectResponse() {
    const headers = new Headers();
    headers.set('Location', '/admin/login');
    headers.append('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`);
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return new Response(null, { status: 302, headers });
}
export const GET: APIRoute = async () => redirectResponse();
export const POST: APIRoute = async () => redirectResponse();
