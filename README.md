# ClickBanker

Scaffold de afiliado ClickBank baseado em MSIA: Astro 7, painel administrativo, produtos, landing pages, tracking de cliques e plugins editoriais/marketing.

## Estado da migração para Cloudflare

O projeto está em migração do Vercel para Cloudflare Workers. Consulte [CLOUDFLARE_MIGRATION.md](./CLOUDFLARE_MIGRATION.md) para a arquitetura, os módulos migrados, o inventário legado e as regras de segurança. Para preparar uma publicação sem executar operações remotas, siga também o [checklist de pré-produção](./CLOUDFLARE_PRODUCTION_PREFLIGHT.md).

**Estado atual:** a migração de código Astro 7 + Cloudflare CLI foi integrada à `main` pelo PR #7 em 27/12/2026. Isso não significa que o Worker esteja publicado ou liberado para produção. Antes do deploy, confirme conta/Worker Cloudflare, D1 e backup, migrations, secrets, cotas Workers AI, mídia e testes funcionais. Siga `CLOUDFLARE_PRODUCTION_PREFLIGHT.md`.

## Stack

- Astro 7 + @astrojs/cloudflare 15 (SSR)
- Cloudflare CLI `cf` e configuração tipada `cloudflare.config.ts`
- React 18 + Tailwind 3 via PostCSS
- Painel administrativo em `/admin`
- D1 para dados operacionais e CMS
- Imagens por URLs HTTPS externas ou arquivos estáticos em `/public` (sem R2)
- Workers AI para geração de rascunhos
- Secrets do Worker para credenciais privadas
- Cron Triggers para tarefas agendadas

As migrações do banco D1 estão em `migrations/`. Consulte `CLOUDFLARE_MIGRATION.md` para a descrição dos fluxos já conectados e das configurações ainda necessárias.

## Desenvolvimento e validação

Use Node.js 22.23.4 ou superior e npm. Execute `npm ci`, depois `npm run cf:build` para gerar o Build Output Cloudflare. Para validar sem publicar, use `npx cf deploy --dry-run --prebuilt`. As migrations D1 no CI são executadas apenas em estado local descartável.

## Segurança

- Nunca commitar tokens, chaves de API, service-account JSON, leads ou histórico de envios.
- Não usar arquivos JSON versionados como banco de dados de dados pessoais.
- Não migrar dados reais de clientes sem revisão e autorização.
- Não executar deploy de produção antes de validar configuração, autenticação, banco, mídia externa/estática e tarefas agendadas.
- Não preencher IDs ou credenciais de infraestrutura com valores fictícios.

## Plugins

Configuração pelo painel em `/admin/plugins`. Mantenha credenciais privadas fora dos arquivos versionados.
