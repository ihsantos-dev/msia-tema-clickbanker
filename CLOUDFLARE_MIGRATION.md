# Migração para Cloudflare Workers

Este repositório está sendo adaptado do Vercel para Cloudflare em etapas. A branch de migração não deve ser publicada até que os acessos a filesystem e os fluxos de dados tenham sido migrados e testados.

## Arquitetura de destino

- **Cloudflare Workers:** runtime SSR das páginas e APIs Astro.
- **D1:** produtos, landing pages, cliques, leads, histórico de sequências, configurações operacionais, redirecionamentos e rate limits.
- **R2:** imagens e arquivos enviados pelo painel.
- **Secrets do Worker:** ADMIN_SECRET, credenciais OpenAI/Pexels, Brevo, Google e chaves de afiliados. Nunca colocar esses valores em arquivos versionados.
- **Cron Triggers:** execução das sequências de e-mail, com idempotência persistida em D1.
- **GitHub:** código e conteúdo público versionado quando isso fizer sentido; nunca leads, histórico de envio ou segredos.

## Recursos D1 previstos

A primeira migração SQL está em migrations/0001_initial.sql. Ela cria as tabelas e índices básicos para catálogo de produtos e páginas de venda; eventos de clique; inscritos e estado de consentimento; histórico idempotente de envios; configurações operacionais; redirecionamentos; e limitação persistente de inscrições.

O schema é uma base de destino. Nesta etapa, as rotas existentes ainda não foram conectadas ao D1.

## Provisionamento (quando a aplicação estiver pronta)

1. Criar o banco D1 clickbanker-db na conta Cloudflare.
2. Criar o bucket R2 clickbanker-uploads.
3. Preencher os identificadores reais no arquivo de configuração do Worker.
4. Aplicar as migrações com wrangler d1 migrations apply clickbanker-db --remote.
5. Configurar secrets pelo painel Cloudflare ou wrangler secret put.
6. Executar os testes de build, rotas públicas, autenticação, newsletter, tracking e painel antes de autorizar deploy.

## Segurança e dados existentes

- Não usar GitHub Contents API como banco para e-mails ou dados pessoais.
- Não migrar automaticamente dados pessoais de arquivos versionados para produção sem revisão e autorização.
- Não inserir tokens, service-account JSON ou chaves em pluginsConfig.json.
- O deploy permanece bloqueado até concluir a migração dos módulos que usam filesystem.
