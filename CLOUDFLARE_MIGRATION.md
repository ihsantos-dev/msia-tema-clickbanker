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

## Redirecionamentos administrativos migrados para D1

A rota `/api/admin/plugins/redirects` passou a ler e gravar diretamente na tabela `redirects` do D1. O middleware do Worker já consulta essa mesma tabela para aplicar os redirecionamentos nas requisições públicas.

- A API não lê nem grava mais `src/data/redirects.json`.
- A sincronização de `vercel.json` foi removida desse fluxo.
- A gravação substitui a lista em uma operação `batch` do D1.
- Entradas são validadas: origem interna, destino em caminho ou URL HTTP(S), códigos 301/302/307/308, origens únicas e limite de 500 regras.
- A rota retorna erro explícito se o binding `DB` não estiver configurado.

O teste de redirecionamento do painel e a renomeação de categorias ainda precisam ser adaptados para ler/gravar no D1; portanto, esta etapa isolada não conclui a migração do módulo inteiro.

### Teste de redirecionamentos

A rota administrativa de teste foi adaptada para Cloudflare Workers:
- remove a dependência de `readDataFile` e do filesystem;
- usa `SITE_URL` do ambiente do Worker, com fallback para a origem da requisição;
- aceita somente caminhos internos e rejeita URLs externas, evitando que a ferramenta seja usada para fazer requisições arbitrárias a outros hosts;
- desativa cache na resposta.

A renomeação de categorias ainda permanece pendente e continua dependente do modelo antigo de arquivos/posts.

## Limitações ainda pendentes

- O `database_id` do Wrangler é intencionalmente um placeholder e precisa ser substituído pelo ID real do D1 antes de qualquer deploy.
- O arquivo `bun.lock` ainda precisa ser regenerado com Bun após a troca de dependências.
- Não há workflow de CI no repositório e o build não foi executado neste ambiente.
- As definições de sequências e alguns dados de remetente ainda são importados dos JSON versionados no build; a migração dessas configurações para D1 é uma etapa futura.
- O agendamento Cron Trigger ainda precisa ser configurado na infraestrutura Cloudflare.
- Outros módulos e plugins ainda contêm dependências de filesystem/Vercel e precisam ser migrados para D1/R2.
- Nenhuma migração de dados pessoais legados foi executada.
- Este PR não é deployável nem deve ser publicado.

## Provisionamento (somente após concluir a migração)

1. Criar o banco D1 `clickbanker-db` na conta Cloudflare.
2. Criar o bucket R2 `clickbanker-uploads`.
3. Preencher os identificadores reais no arquivo de configuração do Worker.
4. Aplicar as migrações com `wrangler d1 migrations apply clickbanker-db --remote`.
5. Configurar os Secrets e variáveis descritos acima.
6. Configurar Cron Trigger e permissões de R2.
7. Executar os testes de build, rotas públicas, autenticação, newsletter, tracking e painel antes de autorizar deploy.

## Segurança e dados existentes

- Não usar GitHub Contents API como banco para e-mails ou dados pessoais.
- Não migrar automaticamente dados pessoais versionados para produção.
- Não inserir tokens, service-account JSON ou chaves em arquivos versionados.
- Backups D1-only não incluem imagens externas nem assets versionados em `/public`; esses arquivos exigem cópia/versionamento separado.
- Não provisionar R2 nem habilitar uploads.
- Este PR não é deployável nem deve ser publicado.
