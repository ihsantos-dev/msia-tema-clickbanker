# Migração para Cloudflare Workers

Este repositório está sendo adaptado do Vercel para Cloudflare em etapas. A branch de migração não deve ser publicada até que os acessos a filesystem e os fluxos de dados tenham sido migrados e testados.

## Arquitetura de destino

- **Cloudflare Workers:** runtime SSR das páginas e APIs Astro.
- **D1:** produtos, landing pages, cliques, leads, histórico de sequências, configurações operacionais, redirecionamentos e rate limits.
- **Imagens e arquivos públicos:** usar assets versionados em `/public` ou URLs HTTPS externas. Uploads no painel e armazenamento R2 estão fora do escopo da arquitetura atual.
- **Secrets do Worker:** ADMIN_SECRET, credenciais OpenAI/Pexels, Brevo, Google e chaves de afiliados. Nunca colocar esses valores em arquivos versionados.
- **Cron Triggers:** execução das sequências de e-mail, com idempotência persistida em D1.
- **GitHub:** código e conteúdo público versionado quando isso fizer sentido; nunca leads, histórico de envio ou segredos.

## Recursos D1 previstos

A primeira migração SQL está em `migrations/0001_initial.sql`. Ela cria as tabelas e índices básicos para catálogo de produtos e páginas de venda; eventos de clique; inscritos e estado de consentimento; histórico idempotente de envios; configurações operacionais; redirecionamentos; e limitação persistente de inscrições.

O schema é uma base de destino. Cada fluxo deve ser migrado e testado antes de ser considerado pronto para produção.

## Provisionamento (somente após concluir a migração)

1. Confirmar o banco D1 `clickbanker-db` e o ID real no ambiente Cloudflare.
2. Preencher os identificadores reais no arquivo de configuração do Worker.
3. Revisar as migrations e aplicá-las somente após aprovação explícita para a operação remota.
4. Configurar secrets pelo painel Cloudflare ou `wrangler secret put`; nunca versionar valores secretos.
5. Executar os testes de build, rotas públicas, autenticação, newsletter, tracking e painel antes de autorizar deploy.

Não provisionar bucket R2 nem habilitar upload de arquivos nesta arquitetura. Backups D1-only guardam dados do banco; não incluem imagens externas nem assets versionados em `/public`. Esses arquivos precisam de cópia/versionamento separado.

## Segurança e dados existentes

- Não usar GitHub Contents API como banco para e-mails ou dados pessoais.
- Não migrar automaticamente dados pessoais de arquivos versionados para produção sem revisão e autorização.
- Não inserir tokens, service-account JSON ou chaves em `pluginsConfig.json`.
- URLs de imagens externas devem usar HTTPS; conteúdo local deve apontar para assets públicos versionados.
- O deploy permanece bloqueado até concluir a migração dos módulos que usam filesystem e validar os fluxos operacionais.
