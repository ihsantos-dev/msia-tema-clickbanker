# Migração para Cloudflare Workers

Este repositório está sendo adaptado do Vercel para Cloudflare em etapas. Esta branch é intermediária e não deve ser publicada até que os módulos restantes, configurações e fluxos operacionais tenham sido migrados e testados.

## Arquitetura desta etapa

- **Cloudflare Workers:** runtime SSR das páginas e APIs Astro.
- **D1:** catálogo de produtos, cliques, inscritos, histórico de sequências, configurações operacionais, redirecionamentos e rate limits.
- **Imagens e arquivos públicos:** URLs HTTPS externas ou assets versionados em `/public`. Uploads no painel e armazenamento R2 não fazem parte da arquitetura atual.
- **Secrets do Worker:** `ADMIN_SECRET`, `BREVO_API_KEY`, `CRON_SECRET` e demais credenciais somente no ambiente Cloudflare; nunca em arquivos versionados.
- **Cron:** o endpoint de processamento exige `Authorization: Bearer CRON_SECRET`; o agendamento real ainda precisa ser configurado e validado.
- **GitHub:** código e conteúdo público versionado quando fizer sentido; nunca leads, histórico de envio ou segredos.

## Recursos D1

A migration inicial está em `migrations/0001_initial.sql`. Ela cria tabelas para produtos, landing pages, cliques, inscritos, envios de sequência, configurações, redirecionamentos e rate limits.

## Fluxos conectados ao D1 nesta branch

- Catálogo administrativo de produtos.
- Redirecionamento afiliado `/go/{slug}` e registro de cliques.
- Métricas administrativas de cliques.
- Inscrição pública `/api/subscribe`, com rate limit persistente.
- Painel de leads.
- Configuração e processamento de sequências de e-mail.
- Integração Brevo por Secret do Worker.

Os dados antigos em arquivos JSON não são importados automaticamente, exceto pelos seeds/configurações de leitura inicial descritos no código. Qualquer migração de dados pessoais deve ser revisada e autorizada antes de execução.

## Secrets e variáveis

- `ADMIN_SECRET`: validação da sessão administrativa e senha de acesso.
- `BREVO_API_KEY`: Secret da API Brevo.
- `CRON_SECRET`: autenticação do endpoint de processamento.
- `BREVO_LIST_ID`: opcional, identificador não secreto da lista.
- `NEWSLETTER_SENDER_EMAIL` e `NEWSLETTER_SENDER_NAME`: remetente das sequências.

## Bloqueios antes de produção

- Substituir o placeholder `database_id` em `wrangler.jsonc` pelo ID real somente após revisão do ambiente.
- Regenerar e validar `bun.lock` com Bun; ele ainda contém `@astrojs/vercel` e não reflete as dependências atuais.
- Reconciliar esta branch com a branch de fundação, que recebeu commits posteriores.
- Revisar autenticação, rate limits, concorrência do Cron e integridade dos fluxos D1.
- Validar migrations em D1 local descartável e executar testes funcionais.
- Configurar Secrets, variáveis e agendamento somente após aprovação.
- Migrar os módulos e plugins restantes que ainda dependem de filesystem/Vercel.

## Segurança e dados existentes

- Não usar GitHub Contents API como banco para e-mails ou dados pessoais.
- Não migrar automaticamente dados pessoais versionados para produção.
- Não inserir tokens, service-account JSON ou chaves em arquivos versionados.
- Backups D1-only não incluem imagens externas nem assets versionados em `/public`; esses arquivos exigem cópia/versionamento separado.
- Não provisionar R2 nem habilitar uploads.
- Este PR não é deployável nem deve ser publicado.
