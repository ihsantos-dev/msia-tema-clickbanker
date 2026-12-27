import type { APIRoute } from 'astro';
import { parseGoogleTrendsFeed } from '../../../lib/marketTrends';

export const prerender = false;

const ALLOWED_REGIONS = new Set(['BR', 'US', 'GB', 'CA', 'AU', 'IN']);

export const GET: APIRoute = async ({ request }) => {
  const region = (new URL(request.url).searchParams.get('region') || 'BR').toUpperCase();
  if (!ALLOWED_REGIONS.has(region)) {
    return new Response(JSON.stringify({ error: 'Região não suportada.' }), {
      status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  try {
    const feedUrl = `https://trends.google.com/trending/rss?geo=${region}`;
    const response = await fetch(feedUrl, {
      headers: { 'Accept': 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'ClickBanker-MarketRadar/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return new Response(JSON.stringify({ error: 'A fonte de tendências está temporariamente indisponível.' }), {
        status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    const xml = await response.text();
    const trends = parseGoogleTrendsFeed(xml);
    if (!trends.length) {
      return new Response(JSON.stringify({ error: 'A fonte respondeu, mas não trouxe tendências reconhecíveis.' }), {
        status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }
    return new Response(JSON.stringify({
      success: true,
      source: 'Google Trends — Trending Now RSS',
      region,
      fetchedAt: new Date().toISOString(),
      trends,
      notice: 'Tendências indicam assuntos em alta, não volume absoluto de buscas, vendas, intenção de compra ou rentabilidade de produtos.',
    }), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=300' },
    });
  } catch {
    return new Response(JSON.stringify({ error: 'Não foi possível consultar as tendências agora. Tente novamente mais tarde.' }), {
      status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
};
