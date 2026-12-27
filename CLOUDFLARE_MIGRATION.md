# Migração para Cloudflare Workers — ClickBanker

Este documento descreve a arquitetura integrada à branch `main` e o estado operacional em 27/12/2026. O código está integrado; as migrations D1 0001–0006 foram aplicadas remotamente com sucesso. O Worker ainda não foi publicado.

## Arquitetura integrada à main

- **Astro 7.5.x + @astrojs/cloudflare 15:** SSR em Cloudflare Workers. O adapter 15 exige Astro 7.4 ou superior.
- **Cloudflare CLI (`cf`):** configuração tipada em `cloudflare.config.ts`, build, desenvolvimento, D1 e validação de deploy. O `cf` 1.0 é GA desde 8 de dezembro de 2026; o projeto usa `cf` 1.4.x.
- **Worker customizado:** `src/worker.ts` importa `handle` de `@astrojs/cloudflare/handler` e mantém o Cron de sequências a cada 15 minutos.
- **D1:** CMS, produtos, afiliados, landing pages, configurações, inscritos, sequências, cliques e redirecionamentos.
- **Workers AI:** binding `AI` e modelo `@cf/google/gemma-4-26b-a4b-it`. A configuração local não força chamadas remotas; inferência real deve ser usada conscientemente, respeitando cotas e limites da conta.
- **Assets estáticos:** arquivos de `public/` servidos pelo binding `ASSETS`.
- **Imagens externas:** URLs HTTPS públicas, validadas antes de salvar; não são baixadas nem copiadas. O adapter usa `imageService: 'passthrough'`, sem transformações Astro/Sharp.
- **Tailwind:** Tailwind 3 mantido, com PostCSS direto. A antiga integração `@astrojs/tailwind` foi removida. O parser CSS foi atualizado por override compatível.
- **Astro Sessions:** desativadas no nível principal da configuração; o projeto usa autenticação própria por cookie/HMAC e não precisa de KV para sessões Astro.
- **Overrides de segurança:** SVGO usa versões corrigidas de `css-select` 7, `css-what` 8.1 e `domutils` 4.1.2; `postcss-selector-parser` está fixado em 6.1.6. O site mantém `imageService: 'passthrough'`, portanto não ativa otimização SVG.
- **Bindings no SSR:** o middleware importa `env` de `cloudflare:workers` e o disponibiliza em `Astro.locals.cloudflareEnv`. Isso substitui `Astro.locals.runtime`, removido no Astro 6, e mantém os handlers testáveis com locals injetáveis.
- **Content Collections:** coleção `blog` migrada para `src/content.config.ts` com loader `glob`; renderização usa `render(entry)`. `robots.txt` é servido dinamicamente para manter o build offline.
- **Sem R2:** nenhum bucket é necessário ou provisionado. Upload administrativo retorna HTTP 410 e a antiga rota `/media/*` retorna HTTP 404.
- **Secrets:** `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` e `CRON_SECRET` serão configurados apenas no ambiente Cloudflare, nunca versionados.
- **Cron:** até 3 envios por execução (teto teórico de 288 por dia), elegibilidade consultada em lote no D1 e chave de idempotência da Brevo. Falhas ambíguas ficam para reconciliação; erros permanentes não são repetidos automaticamente.

## Recursos já implementados

- Painel administrativo com autenticação HMAC-SHA256, cookies `HttpOnly`/`Secure`, rate limit de login persistido em D1 e bloqueio de escritas cross-origin.
- CMS de artigos, categorias, autores, páginas institucionais, produtos, afiliados, landing pages, redirects e configurações.
- Workers AI para geração de rascunhos, Assistente SEO, Radar de Oportunidades e comparador editorial de produtos. A IA não publica automaticamente.
- Importador WordPress: processa XML no navegador e grava conteúdo no D1. Preserva URLs HTTPS externas das imagens; não baixa arquivos.
- Sanitizador HTML permite imagens HTTPS públicas e caminhos estáticos seguros; bloqueia esquemas não HTTPS, credenciais, caminhos ambíguos, Base64 e o legado `/media/`.
- Backup/restauração D1-only v4, com manifesto, SHA-256, prévia, limites, validação de esquema e política de conflitos. O ZIP não inclui imagens externas, assets estáticos, Secrets nem tabelas temporárias de rate limit.
- Backups antigos v2/v3 que dependem de objetos R2 não são compatíveis com a configuração atual sem R2.

## Configuração Cloudflare

`cloudflare.config.ts` é a fonte de verdade da branch de migração e declara:

- Worker `clickbanker` e compatibilidade `nodejs_compat`.
- D1 `clickbanker-db`, ID `49dfbd55-83d5-4e9c-b855-5369f89fb0cb`.
- Workers AI `AI`.
- Assets `ASSETS`.
- `SITE_URL` planejada: `https://clickbanker.ihsantosbitcoin.workers.dev`.
- Cron Trigger a cada 15 minutos.

O antigo `wrangler.jsonc` foi removido da branch de migração. Wrangler permanece como dependência de desenvolvimento apenas para o teste isolado do `HTMLRewriter` em `scripts/test-html-sanitizer.mjs`; não é usado para build, configuração nem deploy do projeto.

## Auditoria de dependências

O lockfile atualizado foi auditado no CI: **2 vulnerabilidades baixas, 0 moderadas, 0 altas e 0 críticas**, tanto na árvore completa quanto nas dependências de produção. As duas referências são o mesmo alerta de Quill 2.0.3, propagado pelo wrapper `react-quill-new`: vulnerabilidade na exportação HTML, sem versão upstream corrigida. O editor não oferece ferramentas de fórmula/vídeo no toolbar e o conteúdo salvo passa pelo sanitizador no servidor. O alerta continua documentado porque o pacote Quill ainda não publicou correção upstream. O alerta foi mantido documentado em vez de aplicar um fork não oficial.

## Validação automatizada

O workflow **Validate Astro 7 and Cloudflare CLI** executa, com permissões `contents: read` e Actions oficiais fixadas por SHA (checkout v7.0.1 e setup-node v7.2.0, runtime Node 24):

1. Instalação congelada com `npm ci` a partir do lockfile versionado (sem regeneração automática nem escrita no repositório).
2. Geração de tipos Cloudflare.
3. Auditoria de dependências.
4. Migrations D1 e smoke test somente em estado local descartável.
5. Round-trip de backup/restauração D1-only v4.
6. Teste do sanitizador no runtime Workers.
7. `cf build` e `cf deploy --dry-run --prebuilt`, sem upload.

A validação do HEAD integrado `a267cc33a6a018abc270c94dc7a72d39839b7abc` passou nos runs [52093098767](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52093098767) e [52093098782](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52093098782). O PR #7 foi mesclado à `main` no commit `354e6bf3b20f2899a31dbd7355623f41c658bf30`. A aprovação do CI não substitui testes funcionais no Worker real.

## Estado da infraestrutura

- Conta Cloudflare dedicada e subdomínio `ihsantosbitcoin.workers.dev` confirmados.
- D1 remoto `clickbanker-db` criado; migrations 0001–0006 aplicadas e verificadas pela execução [#52110723272](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52110723272). O painel mostrava zero tabelas e zero armazenamento antes da aplicação, portanto não havia dados da aplicação preexistentes.
- Worker `clickbanker` ainda não publicado.
- Nenhum dado real foi importado; a hospedagem de origem deve permanecer intacta até inventário e reconciliação.
- R2 não foi provisionado.
- Não há token Cloudflare no GitHub Actions; as validações de build e dry-run devem funcionar sem autenticação remota.

## Limitações e próximos passos

1. Concluir e revisar o CI do PR #6, corrigindo todos os erros sem adicionar Secrets ou autenticação remota ao CI.
2. Fazer inventário de conteúdo e imagens da hospedagem anterior, especialmente URLs legadas `/media/*`. Não migrar ou reescrever conteúdo automaticamente.
3. Confirmar dados de inscritos e histórico na Brevo/origem antes de decidir importação. Contatos que cancelaram inscrição não são reativados automaticamente.
4. Gerar Secrets no ambiente Cloudflare correto, fora do Git e do chat.
5. Revisar migrations e confirmar o destino D1 antes de qualquer aplicação remota.
6. Testar login, CRUD, IA, importadores, backup, Cron e mídia estática/externa no Worker de teste.
7. Só então decidir merge e deploy.

## Operações não executadas

Não houve provisionamento R2, ativação de cobrança, importação de dados reais, alteração de DNS ou deploy do Worker. As migrations remotas 0001–0006 foram aplicadas.
