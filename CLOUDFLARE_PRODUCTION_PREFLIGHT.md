# Checklist de pré-produção — ClickBanker

Este documento organiza a preparação do ambiente Cloudflare sem ativar serviços, aplicar migrações remotas, importar dados ou publicar o Worker.

## Estado confirmado em 26/12/2026

- Conta Cloudflare dedicada ao ClickBanker.
- D1 `clickbanker-db` criado com ID `49dfbd55-83d5-4e9c-b855-5369f89fb0cb`; banco remoto ainda vazio e sem migrações aplicadas.
- R2 não ativado nem provisionado. O bucket `clickbanker-uploads` está declarado no Wrangler, mas não existe ainda.
- Workers AI está declarado no Wrangler com binding `AI` e modelo `@cf/google/gemma-4-26b-a4b-it`.
- `SITE_URL` permanece como `https://example.com`; não é um valor válido para produção.
- Nenhum Worker foi publicado e nenhum dado foi importado.
- CI do HEAD `4af5f56e0f5e2e9fde9edad3caff403f17721629` passou no run [51995362119](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/51995362119).

## Decisões necessárias antes de qualquer publicação

- [ ] Definir a URL HTTPS pública definitiva. Não substituir `SITE_URL` por domínio de exemplo.
- [ ] Decidir expressamente se aceita provisionar R2 e os possíveis custos acima das franquias gratuitas. Até essa decisão, não criar o bucket.
- [ ] Confirmar o inventário e a estratégia de preservação dos dados da hospedagem anterior, incluindo Brevo. Não assumir que arquivos JSON vazios significam ausência de dados.
- [ ] Confirmar quais integrações opcionais serão usadas: Brevo, Amazon PA-API e Google Search Console.
- [ ] Gerar os segredos administrativos novos, de forma independente e segura, fora do Git.

## Recursos e variáveis identificados no código/configuração

| Tipo | Nome | Tratamento |
|---|---|---|
| Worker variable | `SITE_URL` | Obrigatória; URL HTTPS definitiva. |
| Worker secret | `ADMIN_PASSWORD` | Obrigatório para login administrativo. |
| Worker secret | `ADMIN_SESSION_SECRET` | Obrigatório; mínimo de 32 bytes aleatórios. |
| Worker secret | `CRON_SECRET` | Obrigatório para autenticar a chamada do Cron. |
| Worker binding | `DB` | D1 `clickbanker-db`, ID já declarado. |
| Worker binding | `AI` | Workers AI; modelo configurado por `AI_TEXT_MODEL`. |
| Worker binding | `MEDIA` | R2 `clickbanker-uploads`; bloqueado até decisão e provisionamento explícitos. |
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

### 2. Resolver os bloqueios de configuração

- Definir a URL HTTPS definitiva e substituir o placeholder em `wrangler.jsonc`.
- Confirmar a decisão de R2 antes de criar `clickbanker-uploads`. O código usa o binding `MEDIA`; não publicar uma configuração que declare o bucket sem provisioná-lo.
- Configurar os Secrets obrigatórios somente no Worker correto, usando o painel Cloudflare ou `wrangler secret put NOME_DO_SECRET`. Inserir os valores diretamente no prompt seguro do terminal, nunca em argumentos, arquivos ou commits.
- Configurar integrações opcionais apenas depois de confirmar que serão utilizadas.

### 3. Aplicar D1 — somente após aprovação do destino

Primeiro revisar a lista e o conteúdo das migrations `0001` a `0004`, confirmar que o banco está vazio e que o ID é o esperado. Só então, em uma etapa separada e deliberada:

```bash
npx wrangler d1 migrations apply clickbanker-db --remote
npx wrangler d1 migrations list clickbanker-db --remote
```

A aplicação remota altera o banco. Não executar junto com outras ações e não importar dados durante a mesma etapa.

### 4. Testes antes de publicar

- Build e validação do bundle Cloudflare.
- Login, logout, sessão, bloqueio de origem e rate limit.
- Criar, editar, salvar e publicar artigo de teste; verificar que rascunhos não aparecem publicamente.
- Gerar artigo via Workers AI e conferir falha/timeout do modelo.
- CRUD de produtos, landing pages, redirects e configurações.
- Newsletter e Cron com destinatários de teste e limites de envio.
- Upload e leitura de mídia, apenas depois de R2 estar provisionado.
- Backup, prévia e restauração em recursos descartáveis antes de usar dados reais.
- Importação legada com prévia, contagens e amostras; manter a origem intacta até concluir a reconciliação.

### 5. Publicação

Publicar somente quando todos os itens acima estiverem aprovados, nenhum placeholder permanecer e a configuração do Worker corresponder aos recursos provisionados. Após o deploy, validar as rotas públicas e administrativas antes de alterar DNS ou encerrar a hospedagem anterior.

## Ações que permanecem bloqueadas

Até resolver as decisões e aprovações acima, não executar:

- criação/ativação do bucket R2;
- aplicação de migrations no D1 remoto;
- importação/restauração de dados reais;
- configuração ou exposição de segredos em texto claro;
- deploy do Worker, mudança de DNS ou desligamento da origem.

Este checklist não autoriza cobranças, migrações de dados nem publicação; serve para impedir que essas operações ocorram por engano.
