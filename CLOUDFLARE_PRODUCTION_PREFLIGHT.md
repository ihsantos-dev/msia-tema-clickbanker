# Checklist de pré-produção — ClickBanker

Este documento registra a preparação do ambiente Cloudflare sem ativar serviços pagos, aplicar migrações remotas, importar dados ou publicar o Worker.

## Estado confirmado em 26/12/2026

- Conta Cloudflare dedicada ao ClickBanker.
- Subdomínio workers.dev confirmado na conta: `ihsantosbitcoin.workers.dev`.
- URL planejada para o Worker: `https://clickbanker.ihsantosbitcoin.workers.dev`. **Ainda não está ativa**, pois o Worker `clickbanker` não foi publicado.
- D1 `clickbanker-db` criado com ID `49dfbd55-83d5-4e9c-b855-5369f89fb0cb`; banco remoto ainda vazio e sem migrações aplicadas.
- R2 não foi provisionado. A decisão atual é manter o projeto sem R2: binding ausente da configuração tipada, upload desativado, rota antiga `/media/*` desativada e backup/restauração D1-only v4 implementados. Mídia externa e arquivos estáticos não são copiados pelo backup.
- Workers AI está declarado em `cloudflare.config.ts` com binding `AI` e modelo `@cf/google/gemma-4-26b-a4b-it`; disponibilidade e cotas devem ser confirmadas na conta antes de uso real.
- Cron de newsletter configurado em `cloudflare.config.ts` para cada 15 minutos, com até 3 envios por execução (teto teórico de 288/dia). Elegibilidade é consultada em lote no D1; retries usam chave idempotente da Brevo. Falhas ambíguas e erros permanentes não são repetidos automaticamente; 429 pode ser tentado novamente.
- `cloudflare.config.ts` contém a URL planejada acima em `SITE_URL`; ela não deve ser tratada como endereço ativo até o Worker existir.
- Nenhum Worker foi publicado e nenhum dado real foi importado.

- PR #6 (`chore/astro7-cloudflare-cf-migration`) atualiza Astro para 7.5.x, adapter Cloudflare 15, e usa `cf` com configuração tipada. Tailwind 3 foi preservado via PostCSS; a integração antiga `@astrojs/tailwind` foi removida. A CLI `cf` está em disponibilidade geral (GA) desde 8 de dezembro de 2026.
- Auditoria `npm audit --omit=dev`: 2 alertas baixos, sem alertas moderados, altos ou críticos nas dependências de produção. Os alertas restantes vêm de Quill 2.0.3 e seu wrapper, relativos à exportação HTML; o advisory não tem patch upstream conhecido.
- Auditoria do lockfile atualizado do PR #6: **2 alertas baixos, 0 moderados, 0 altos e 0 críticos**, tanto na árvore completa quanto nas dependências de produção. Os dois registros referem-se ao mesmo alerta do Quill 2.0.3 propagado por `react-quill-new`; não existe patch upstream publicado. O toolbar não expõe fórmulas/vídeos e o conteúdo é sanitizado no servidor; o alerta continua documentado porque não existe correção upstream publicada. Os demais alertas foram eliminados por atualizações e overrides testados. A otimização AVIF/Sharp está desativada com `imageService: 'passthrough'`.
- CI completo do PR #6 passou nos runs [52009685062](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52009685062), [52010467692](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52010467692) e [52018540794](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52018540794): instalação congelada, tipos Cloudflare, auditoria, migrations D1 locais, smoke test, backup v4, sanitizador, `cf build` e `cf deploy --dry-run --prebuilt`. O dry-run não fez upload e não exigiu token Cloudflare. O workflow agora usa permissões `contents: read`, `npm ci` com lockfile versionado e Actions oficiais compatíveis com Node 24 fixadas por SHA.
- PRs #1 a #4 e o PR #6 continuam abertos e em rascunho. O PR #6 é uma atualização isolada Astro 7/Cloudflare CLI baseada no PR #4. A cadeia de dependências está definida: #1 (`feat/cloudflare-workers-foundation`) → #2 (`feat/cloudflare-runtime-astro5`) → #3 (`feat/cloudflare-d1-redirects`) → #4 (`feat/cloudflare-workers-ai-content`). O PR #4 foi retargetado para a branch do PR #3, sem merge de código.
- A branch do PR #1 diverge da `main`: está 7 commits à frente e 4 atrás da `main`. É necessário revisar/sincronizar essa divergência antes de qualquer merge sequencial. Não forçar merge nem descartar commits.

## Bloqueios atuais

- [x] Adaptar os campos de imagem do editor de artigos, logo/favicon, autores, produtos e landing pages para URL HTTPS ou assets em `/public`; uploads diretos foram removidos/desativados.
- [x] Exportação e restauração D1-only implementadas no formato v4; imagens externas e arquivos estáticos não são incluídos.
- [ ] Fazer revisão visual e testes funcionais de imagens externas e assets `/public` no Worker real, depois de configurar o ambiente.
- [x] CI do PR #6 aprovado nos runs [52009685062](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52009685062), [52009850988](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52009850988) e [52010150649](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52010150649), incluindo `cf build` e `cf deploy --dry-run --prebuilt` sem autenticação nem upload.
- [ ] Executar testes funcionais das rotas no Worker real antes de considerar o ambiente pronto.
- [ ] Confirmar inventário e estratégia de preservação dos dados da hospedagem anterior, incluindo Brevo. Não assumir que arquivos JSON vazios significam ausência de dados.
- [ ] Contatos que já cancelaram inscrição não são reativados automaticamente (HTTP 409); implementar um fluxo explícito de nova confirmação antes de permitir reentrada.
- [ ] Confirmar quais integrações opcionais serão usadas: Brevo, Amazon PA-API e Google Search Console.
- [ ] Gerar os segredos administrativos novos, de forma independente e segura, fora do Git.

## Recursos e variáveis identificados no código/configuração

| Tipo | Nome | Tratamento |
|---|---|---|
| Worker variable | `SITE_URL` | URL planejada; confirmar após criar o Worker. |
| Worker secret | `ADMIN_PASSWORD` | Obrigatório para login administrativo. |
| Worker secret | `ADMIN_SESSION_SECRET` | Obrigatório; mínimo de 32 bytes aleatórios. |
| Worker secret | `CRON_SECRET` | Obrigatório para autenticar a chamada do Cron. |
| Worker binding | `DB` | D1 `clickbanker-db`, ID já declarado; remoto ainda vazio. |
| Worker binding | `AI` | Workers AI; modelo configurado por `AI_TEXT_MODEL`. |
| Mídia | R2 | Não utilizado; upload R2 desativado. Usar URLs HTTPS externas ou `/public`. |
| Integração opcional | `BREVO_API_KEY` | Configurar como Secret apenas se Brevo for usado. |
| Integração opcional | `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY` | Somente se a importação PA-API for usada. |
| Integração opcional | `GSC_SERVICE_ACCOUNT_JSON` | Somente se Search Console for usado. |

Não coloque valores secretos neste arquivo, no GitHub, em Issues ou no chat. Antes de configurar variáveis adicionais de e-mail/remetente, conferir os nomes exatos no código e na configuração do painel; não inventar nomes.

## Sequência segura de preparação

### 1. Validar a conta e o destino sem alterar recursos

A integração GitHub disponível nesta sessão não permite consultar nem configurar a conta Cloudflare. Os comandos abaixo devem ser executados pelo responsável no terminal autenticado. Eles são consultas de identificação/listagem e não aplicam migrations nem publicam o Worker.

Executar localmente, após autenticar a Cloudflare CLI na conta dedicada ao ClickBanker:

```bash
npx cf auth whoami
npx cf d1 list
npx cf d1 migrations list 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
```

Conferir visualmente que a conta e o banco correspondem ao ClickBanker. Não executar `migrations apply` nesta etapa.

### 2. Estado da adaptação sem R2

- Manter imagens em `public/` e URLs HTTPS externas. O backup D1-only v4 não copia esses arquivos nem baixa imagens externas.
- Upload administrativo desativado com resposta HTTP 410; rota pública antiga `/media/*` retorna 404. Imagens legadas que apontam para `/media/...` não funcionarão neste modo e exigem inventário/migração deliberada antes de qualquer corte.
- Editor de artigos: capa por URL/caminho `/public`; imagens inline inseridas por URL; imagens `data:image/...;base64` são recusadas ao salvar para evitar gravar blobs grandes no D1.
- Logo/favicon, imagens de artigos, produtos ClickBank e afiliados, autores, avatares de landing pages, imagens sociais de Sobre/Contato e galeria do Instagram usam URLs HTTPS ou assets estáticos seguros, sem upload direto.
- Importador WordPress não baixa nem armazena imagens: preserva URLs HTTPS externas seguras no conteúdo e na capa; imagens não são incluídas no backup. A contagem exibida refere-se a imagens de capa externas preservadas.
- Restauração aceita somente backup D1-only v4. A API rejeita backups legados v2/v3 com HTTP 410 porque dependem de mídia R2; não há importação parcial silenciosa.
- CI aprovado no HEAD `ce209d8062c5b809d8d23bf1fdae1847478a1de0`, run `52005487707` (validação anterior; não substitui a execução do HEAD atual). A aprovação cobre o código desta branch; não equivale à validação de cada branch-base isolada nem a testes no Worker remoto.


### 3. Resolver os bloqueios de configuração

- Confirmar que o Worker `clickbanker` poderá usar o subdomínio workers.dev indicado.
- Configurar os Secrets obrigatórios somente no Worker correto, usando o painel Cloudflare ou `cf workers secrets update NOME_DO_SECRET --worker clickbanker`. Inserir os valores diretamente no prompt seguro do terminal, nunca em argumentos, arquivos ou commits.
- Configurar integrações opcionais apenas depois de confirmar que serão utilizadas.
- Não criar R2, habilitar cobrança, mudar DNS ou configurar domínio personalizado.

### 4. Aplicar D1 — somente após aprovação do destino

Primeiro revisar a lista e o conteúdo das migrations `0001` a `0004`, confirmar que o banco está vazio e que o ID é o esperado. Só então, em uma etapa separada e deliberada:

```bash
npx cf d1 migrations apply 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
npx cf d1 migrations list 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
```

A aplicação remota altera o banco. Não executar junto com outras ações e não importar dados durante a mesma etapa.

### 5. Testes antes de publicar

- Build e validação do bundle Cloudflare.
- Login, logout, sessão, bloqueio de origem e rate limit.
- Criar, editar, salvar e publicar artigo de teste; verificar que rascunhos não aparecem publicamente.
- Gerar artigo via Workers AI e conferir falha/timeout do modelo e limites de uso.
- CRUD de produtos, landing pages, redirects e configurações.
- URLs externas e arquivos estáticos de mídia; confirmar que nenhuma rota depende de R2.
- Backup e restauração D1 em recursos descartáveis, sem prometer restauração de mídia.
- Newsletter e Cron com destinatários de teste e limites de envio.
- Importação legada com prévia, contagens e amostras; manter a origem intacta até concluir a reconciliação.

### 6. Publicação

Publicar somente quando todos os itens acima estiverem aprovados, nenhum placeholder permanecer e a configuração do Worker corresponder aos recursos provisionados. Após o deploy, validar as rotas públicas e administrativas antes de alterar DNS ou encerrar a hospedagem anterior.

## Estado dos PRs e integração de branches

- PR #1: base `main`, branch `feat/cloudflare-workers-foundation`; está 7 commits à frente e 4 atrás de `main`.
- PR #2: base `feat/cloudflare-workers-foundation`, branch `feat/cloudflare-runtime-astro5`.
- PR #3: base `feat/cloudflare-runtime-astro5`, branch `feat/cloudflare-d1-redirects`.
- PR #4: base `feat/cloudflare-d1-redirects`, branch `feat/cloudflare-workers-ai-content`; base da migração Astro 7.
- PR #6: base `feat/cloudflare-workers-ai-content`, branch `chore/astro7-cloudflare-cf-migration`; Astro 7.5.x + adapter 15 + `cf` 1.4.x; CI aprovado, lockfile atualizado e PR ainda em rascunho para revisão.
- Próxima ação de GitHub: revisar os quatro commits exclusivos de `main` e os quatro commits exclusivos do PR #1; só depois sincronizar a branch-base e revalidar a cadeia. Não fazer merge automático.

## Ações que permanecem bloqueadas

Até resolver as decisões e aprovações acima, não executar:

- criação/ativação do bucket R2;
- aplicação de migrations no D1 remoto;
- importação/restauração de dados reais;
- configuração ou exposição de segredos em texto claro;
- deploy do Worker, mudança de DNS ou desligamento da origem.

Este checklist não autoriza cobranças, migrações de dados nem publicação; serve para impedir que essas operações ocorram por engano.
