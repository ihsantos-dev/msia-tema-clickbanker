# ClickBanker

Scaffold de afiliado ClickBank baseado em MSIA: Astro 5, painel administrativo, produtos, landing pages, tracking de cliques e plugins editoriais/marketing.

## Estado da migração para Cloudflare

O projeto está em migração do Vercel para Cloudflare Workers. Consulte [CLOUDFLARE_MIGRATION.md](./CLOUDFLARE_MIGRATION.md) para a arquitetura, plano de provisionamento e regras de segurança.

**Importante:** a migração ainda não está concluída. O runtime atual e algumas rotas ainda dependem de filesystem e APIs específicas do Vercel. Não publique esta branch nem configure tráfego de produção até que os módulos de armazenamento, autenticação, newsletter, tracking, uploads e tarefas agendadas estejam migrados e testados.

## Stack atual

- Astro 5 + React 18 + Tailwind 3
- Painel administrativo em `/admin`
- Conteúdo Markdown em `src/content/blog/`
- Configuração e dados legados em `src/data/`
- Plugins de SEO, Google Search Console, GA4, Meta Pixel, Brevo, afiliados, AdSense, IA, redirects, social sharing e importação WordPress.

## Arquitetura Cloudflare de destino

- Workers para SSR e APIs.
- D1 para produtos, landing pages, cliques, leads, histórico de e-mails, configurações e redirects.
- R2 para uploads.
- Secrets do Worker para credenciais e chaves privadas.
- Cron Triggers para sequências de e-mail.

O primeiro schema D1 está em `migrations/0001_initial.sql`. Ele define a estrutura inicial, mas as rotas ainda precisam ser conectadas a ela.

## Desenvolvimento local

Requer Bun ou Node.js compatível com a versão do Astro instalada.

```bash
bun install
bun run dev
```

Acesse `http://localhost:4321/admin`. Defina uma senha local forte em `.env` usando `.env.example` como referência.

## Segurança

- Nunca commitar tokens, chaves de API, service-account JSON, leads ou histórico de envios.
- Não usar arquivos JSON versionados como banco de dados de dados pessoais.
- Não migrar dados reais de clientes sem revisão e autorização.
- Não executar deploy até os testes de migração serem aprovados.

## Plugins

Configuração pelo painel em `/admin/plugins`. Mantenha credenciais privadas fora dos arquivos versionados.
