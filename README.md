# ClickBanker

Scaffold de afiliado ClickBank baseado em MSIA: Astro 5, painel administrativo, produtos, landing pages, tracking de cliques e plugins editoriais/marketing.

## Estado da migração para Cloudflare

O projeto está em migração do Vercel para Cloudflare Workers. Consulte [CLOUDFLARE_MIGRATION.md](./CLOUDFLARE_MIGRATION.md) para a arquitetura, os módulos migrados, o inventário legado e as regras de segurança. Para preparar uma publicação sem executar operações remotas, siga também o [checklist de pré-produção](./CLOUDFLARE_PRODUCTION_PREFLIGHT.md).

**Importante:** a migração ainda não está concluída nem liberada para produção. A branch atual é de desenvolvimento e validação. Não configure tráfego de produção até concluir a revisão de todos os módulos, provisionar os recursos Cloudflare e executar testes de integração no Worker real.

## Stack

- Astro 5 + Cloudflare Workers (SSR)
- React 18 + Tailwind 3
- Painel administrativo em `/admin`
- D1 para dados operacionais e CMS
- Imagens por URLs HTTPS externas ou arquivos estáticos em `/public` (sem R2)
- Workers AI para geração de rascunhos
- Secrets do Worker para credenciais privadas
- Cron Triggers para tarefas agendadas

As migrações do banco D1 estão em `migrations/`. Consulte `CLOUDFLARE_MIGRATION.md` para a descrição dos fluxos já conectados e das configurações ainda necessárias.

## Desenvolvimento local

A CI atual usa `npm ci` e valida o build Astro e o bundle Cloudflare. Para reproduzir a validação local, use Node.js e npm compatíveis com o workflow e execute `npm ci` seguido de `npm run build`. Não misture gerenciadores de pacotes nem regenere o lockfile sem necessidade.

## Segurança

- Nunca commitar tokens, chaves de API, service-account JSON, leads ou histórico de envios.
- Não usar arquivos JSON versionados como banco de dados de dados pessoais.
- Não migrar dados reais de clientes sem revisão e autorização.
- Não executar deploy de produção antes de validar configuração, autenticação, banco, mídia externa/estática e tarefas agendadas.
- Não preencher IDs ou credenciais de infraestrutura com valores fictícios.

## Plugins

Configuração pelo painel em `/admin/plugins`. Mantenha credenciais privadas fora dos arquivos versionados.
