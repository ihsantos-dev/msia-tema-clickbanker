import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';

// Use an isolated config so this harness does not depend on production D1/R2/assets placeholders.
const configPath = 'wrangler.sanitizer-test.jsonc';
writeFileSync(configPath, JSON.stringify({
  name: 'clickbanker-sanitizer-test',
  main: './scripts/sanitizer-test-worker.ts',
  compatibility_date: '2026-12-25',
  compatibility_flags: ['nodejs_compat']
}));

const port = 8799;
const url = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, [
  'node_modules/wrangler/bin/wrangler.js', 'dev', '--config', configPath,
  '--local', '--ip', '127.0.0.1', '--port', String(port)
], { stdio: ['ignore', 'pipe', 'pipe'] });

let logs = '';
child.stdout.on('data', chunk => { logs += chunk.toString(); });
child.stderr.on('data', chunk => { logs += chunk.toString(); });

async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Wrangler encerrou antes do teste:\n${logs}`);
    try {
      const response = await fetch(url, { method: 'GET', signal: AbortSignal.timeout(2_000) });
      if (response.status === 405) return;
      if (response.status >= 500) throw new Error(`Worker respondeu ${response.status}: ${await response.text()}\\n${logs}`);
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`Timeout aguardando o Worker de teste:\n${logs}`);
}

try {
  await waitForServer();
  const hostile = [
    '<p onclick="alert(1)" style="color:red">Texto seguro</p>',
    '<script>globalThis.pwned = true</script>',
    '<iframe src="https://attacker.example">conteúdo embutido</iframe>',
    '<a href="javascript:alert(1)" onclick="alert(2)">link perigoso</a>',
    '<a href="//attacker.example" target="_blank">link externo ambíguo</a>',
    '<a href="https://example.com" target="_blank">link HTTPS</a>',
    '<img src="https://user:pass@attacker.example/pixel" onerror="alert(1)">',
    '<img src="//attacker.example/pixel" onerror="alert(1)">',
    '<img src="data:image/png;base64,AAAA" onerror="alert(1)">',
    '<img src="https://images.example/foto.webp" onerror="alert(1)" alt="Foto externa">',
    '<img src="/assets/foto-segura.webp" onerror="alert(1)" alt="Foto estática">',
    '<img src="/media/foto-antiga.webp" onerror="alert(1)" alt="Foto legada">',
    '<svg onload="alert(1)"><script>alert(1)</script></svg>',
    '<style>body{display:none}</style>'
  ].join('');

  const response = await fetch(url, { method: 'POST', body: hostile, signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200);
  const output = await response.text();

  assert.match(output, /<p>Texto seguro<\/p>/i);
  assert.doesNotMatch(output, /<script|<iframe|<svg|<style|onclick|onerror|javascript:|attacker\.example|data:image|src="\\/media\\//i);
  assert.match(output, /href="https:\/\/example\.com"/i);
  assert.match(output, /rel="noopener noreferrer"/i);
  assert.match(output, /src="https:\/\/images\.example\/foto\.webp"/i);
  assert.match(output, /src="\/assets\/foto-segura\.webp"/i);
  assert.match(output, /alt="Foto estática"/i);

  console.log('HTMLRewriter sanitizer tests passed: active content, event handlers, unsafe URLs, safe HTTPS and /public images.');
} finally {
  child.kill('SIGTERM');
  try { unlinkSync(configPath); } catch {}
}
