import type { APIRoute } from 'astro';
import { readData } from '../lib/readData';
import { generateRobotsTxt } from '../lib/robotsDefault';

// Em output server, servir robots.txt dinamicamente evita inicializar bindings Cloudflare no build Node.
export const GET: APIRoute = () => {
    const cfg = readData<any>('siteConfig.json') || {};
    const body = generateRobotsTxt(cfg.url || '', cfg.robots || {});
    return new Response(body, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
};
