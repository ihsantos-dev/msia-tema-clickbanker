import assert from 'node:assert/strict';
import { parseGoogleTrendsFeed } from '../src/lib/marketTrends.ts';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss><channel>
  <item><title>Assunto em alta</title><ht:approx_traffic>20,000+</ht:approx_traffic><pubDate>Sun, 27 Dec 2026 12:00:00 GMT</pubDate><link>https://trends.google.com/trending?geo=BR</link></item>
  <item><title>Segundo assunto</title><ht:approx_traffic>5,000+</ht:approx_traffic><link>https://example.com/nao-confiavel</link></item>
  <item><title></title><link>https://trends.google.com/</link></item>
</channel></rss>`;
const trends = parseGoogleTrendsFeed(xml);
assert.equal(trends.length, 2);
assert.equal(trends[0].title, 'Assunto em alta');
assert.equal(trends[0].traffic, '20,000+');
assert.equal(trends[0].url, 'https://trends.google.com/trending?geo=BR');
assert.equal(trends[1].url, null, 'URLs fora do domínio oficial devem ser descartadas');
assert.throws(() => parseGoogleTrendsFeed('x'.repeat(2_000_001)), /inválido ou muito grande/);
console.log('Google Trends feed parser: all tests passed.');
