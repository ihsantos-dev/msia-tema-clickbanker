import { XMLParser } from 'fast-xml-parser';

export type MarketTrend = {
  title: string;
  traffic: string | null;
  publishedAt: string | null;
  url: string | null;
};

const parser = new XMLParser({
  ignoreAttributes: true,
  trimValues: true,
  parseTagValue: false,
});

function asText(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'number') return String(value);
  return null;
}

export function parseGoogleTrendsFeed(xml: string): MarketTrend[] {
  if (typeof xml !== 'string' || xml.length > 2_000_000) {
    throw new Error('Feed de tendências inválido ou muito grande.');
  }
  const parsed = parser.parse(xml);
  const raw = parsed?.rss?.channel?.item;
  const items = Array.isArray(raw) ? raw : raw ? [raw] : [];

  return items.slice(0, 30).flatMap((item: Record<string, unknown>) => {
    const title = asText(item.title);
    if (!title) return [];
    let url: string | null = null;
    const candidate = asText(item.link);
    if (candidate) {
      try {
        const parsedUrl = new URL(candidate);
        if (parsedUrl.protocol === 'https:' && parsedUrl.hostname === 'trends.google.com') {
          url = parsedUrl.toString();
        }
      } catch {
        url = null;
      }
    }
    return [{
      title,
      traffic: asText(item['ht:approx_traffic']),
      publishedAt: asText(item.pubDate),
      url,
    }];
  });
}
