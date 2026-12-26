# Checklist de pré-produção — ClickBanker

Este documento registra a preparação do ambiente Cloudflare sem ativar serviços pagos, aplicar migrações remotas, importar dados ou publicar o Worker.

## Estado confirmado em 26/12/2026

- Conta Cloudflare dedicada ao ClickBanker.
- Subdomínio workers.dev confirmado na conta: `ihsantosbitcoin.workers.dev`.
- URL planejada para o Worker: `https://clickbanker.ihsantosbitcoin.workers.dev`. **Ainda não está ativa**, pois o Worker `clickbanker` não foi publicado.
- D1 `clickbanker-db` criado com ID `49dfbd55-83d5-4e9c-b855-5369f89fb0cb`; banco remoto ainda vazio e sem migrações aplicadas.
- R2 não foi provisionado. A decisão atual é manter o projeto sem R2 para respeitar a meta de operar no plano gratuito; o código ainda tem dependências obrigatórias de mídia que precisam ser adaptadas antes do deploy.
- Workers AI está declarado no Wrangler com binding `AI` e modelo `@cf/google/gemma-4-26b-a4b-it`; disponibilidade e cotas devem ser confirmadas na conta antes de uso real.
- `wrangler.jsonc` já contém a URL planejada acima em `SITE_URL`; ela não deve ser tratada como endereço ativo até o Worker existir.
- Nenhum Worker foi publicado e nenhum dado real foi importado.
- CI do commit `d9eef57fbbbb98d820c33e71a14043d630cf6795` passou no run [51998158916](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/51998158916).

## Bloqueios atuais

- [ ] Adaptar uploads e entrega de mídia para um modo sem R2. A interface já aceita URLs externas, mas o endpoint de upload e a rota pública `/media/*` ainda dependem de `MEDIA`.
- [ ] Adaptar exportação/importação para backup D1 sem R2, deixando explícito que arquivos de mídia externos não são incluídos. Não chamar esse modo de backup completo.
- [ ] Revisar os componentes e fluxos que dependem de uploads (CMS, produtos, autores, logo/favicon e imagens de landing pages) e oferecer alternativa clara por URL ou arquivos estáticos.
- [ ] Executar build e testes após as adaptações; não remover apenas o binding R2 do Wrangler sem alterar os fluxos dependentes.
- [ ] Confirmar inventário e estratégia de preservação dos dados da hospedagem anterior, incluindo Brevo. Não assumir que arquivos JSON vazios significam ausência de dados.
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
| Worker binding | `MEDIA` | R2 `clickbanker-uploads`; não provisionar. Remover a dependência no código antes do deploy. |
| Integração opcional | `BREVO_API_KEY` | Configurar como Secret apenas se Brevo for usado. |
| Integração opcional | `AMAZON_ACCESS_KEY`, `AMAZON_SECRET_KEY` | Somente se a importação PA-API for usada. |
| Integração opcional | `GSC_SERVICE_ACCOUNT_JSON` | Somente se Search Console for usado. |

Não coloque valores secretos neste arquivo, no GitHub, em Issues ou no chat. Antes de configurar variáveis adicionais de e-mail/remetente, conferir os nomes exatos no código e na configuração do painel; não inventar nomes.

## Sequência segura de preparação

### 1. Validar a conta e o destino sem alterar recursos

Executar localmente, após autenticar Wrangler na conta dedicada ao ClickBanker:

```bash
npx wrangler whoami
npx wrangler d1 info clickbanker-db
npx wrangler d1 migrations list clickbanker-db --remote
```

Conferir visualmente que a conta e o banco correspondem ao ClickBanker. Não executar `migrations apply` nesta etapa.

### 2. Adaptar a aplicação sem R2

- Manter imagens existentes em `public/` e URLs HTTPS externas.
- Desativar upload R2 com resposta clara e sem simular sucesso.
- Não converter imagens para Base64 dentro do D1: isso aumentaria o banco e não é uma substituição adequada para armazenamento de mídia.
- Separar backup D1 de backup de arquivos. A exportação D1 deve avisar que não inclui imagens externas ou arquivos estáticos.
- Só depois dos testes, retirar a declaração `r2_buckets` do Wrangler e qualquer tipo/importação que exija o binding.

### 3. Resolver os bloqueios de configuração

- Confirmar que o Worker `clickbanker` poderá usar o subdomínio workers.dev indicado.
- Configurar os Secrets obrigatórios somente no Worker correto, usando o painel Cloudflare ou `wrangler secret put NOME_DO_SECRET`. Inserir os valores diretamente no prompt seguro do terminal, nunca em argumentos, arquivos ou commits.
- Configurar integrações opcionais apenas depois de confirmar que serão utilizadas.
- Não criar R2, habilitar cobrança, mudar DNS ou configurar domínio personalizado.

### 4. Aplicar D1 — somente após aprovação do destino

Primeiro revisar a lista e o conteúdo das migrations `0001` a `0004`, confirmar que o banco está vazio e que o ID é o esperado. Só então, em uma etapa separada e deliberada:

```bash
npx wrangler d1 migrations apply clickbanker-db --remote
npx wrangler d1 migrations list clickbanker-db --remote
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

## Ações que permanecem bloqueadas

Até resolver as decisões e aprovações acima, não executar:

- criação/ativação do bucket R2;
- aplicação de migrations no D1 remoto;
- importação/restauração de dados reais;
- configuração ou exposição de segredos em texto claro;
- deploy do Worker, mudança de DNS ou desligamento da origem.

Este checklist não autoriza cobranças, migrações de dados nem publicação; serve para impedir que essas operações ocorram por engano.
