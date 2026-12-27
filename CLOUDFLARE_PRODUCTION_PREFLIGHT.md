# Pré-produção Cloudflare — ClickBanker

Atualizado em 27/12/2026 após a aplicação remota das migrations 0001–0006.

## Estado confirmado no repositório

- A migração Astro 7 + Cloudflare CLI está integrada à `main` pelo PR #7.
- Commit de merge: `354e6bf3b20f2899a31dbd7355623f41c658bf30`.
- CI de validação no HEAD integrado foi aprovado: build e validate concluídos com sucesso.
- Build Cloudflare e `cf deploy --dry-run --prebuilt` passaram anteriormente sem upload.
- Configuração tipada em `cloudflare.config.ts`; Worker planejado: `clickbanker`.
- URL planejada (ainda não confirmada como ativa): `https://clickbanker.ihsantosbitcoin.workers.dev`.
- D1 esperado: `clickbanker-db`, ID `49dfbd55-83d5-4e9c-b855-5369f89fb0cb`.
- Migrations versionadas: `0001_initial.sql` até `0006_rate_limit_retention.sql`.
- R2 não é usado: uploads estão desativados, mídia legada `/media/*` não é servida; imagens devem ser HTTPS externas ou assets em `/public`.
- As seis migrations remotas foram aplicadas com sucesso em 27/12/2026 pela execução GitHub Actions [#52110723272](https://github.com/ihsantos-dev/msia-tema-clickbanker/actions/runs/52110723272); a etapa final de verificação concluiu sem migrations pendentes.
- Antes da aplicação, o painel D1 mostrava zero tabelas, zero armazenamento e nenhuma linha gravada; portanto, não havia dados da aplicação preexistentes para exportar. Isso não deve ser interpretado como um backup.

## Pipeline de publicação ainda não configurado

Os workflows de validação executam testes, build e `cf deploy --dry-run --prebuilt`. A `main` agora também contém um workflow de publicação real, mas ele é manual e depende de secrets e pré-requisitos Cloudflare configurados. Portanto, CI verde **não significa que o Worker foi publicado**.

## Workflow de publicação manual protegido

O workflow `.github/workflows/cloudflare-deploy.yml` publica somente quando iniciado manualmente a partir da branch `main`, dentro do GitHub Environment `production`, e quando o operador marca a confirmação de pré-requisitos. A etapa de checkout fixa o código publicado na própria `main`, impedindo selecionar uma branch de trabalho para produção. Ele exige os GitHub Actions secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`, executa build e dry-run antes de `cf deploy --prebuilt`. O workflow **não aplica migrations D1** e não cria os secrets de runtime do Worker.

Antes de habilitar o workflow:
1. Criar um API Token Cloudflare restrito à conta e permissões mínimas necessárias para publicar Workers e acessar o D1 conforme o CLI exigir.
2. Salvar o token e o Account ID como GitHub Actions secrets com os nomes exatos acima; nunca commitar ou enviar valores pelo chat.
3. No Worker, configurar `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` (32 bytes ou mais) e `CRON_SECRET` diretamente no Cloudflare.
4. As migrations 0001–0006 já estão aplicadas e verificadas. Para qualquer migration futura, conferir o estado atual, fazer backup e revisar o SQL antes de executar.
5. Manter `ENABLE_EMAIL_SEQUENCES` ausente ou `false`.

O primeiro disparo deve ser feito somente após concluir esses passos. Um deploy bem-sucedido publica o Worker, mas não substitui testes funcionais de produção nem autoriza envios automáticos de e-mail.

## Estado externo ainda não verificado nesta sessão

Não há conexão operacional com a conta Cloudflare disponível nesta sessão. Portanto, não foi possível confirmar o Worker, o estado atual do D1, a existência dos secrets ou as cotas AI diretamente na conta. Um registro anterior indicava D1 criado e vazio e Worker ainda não publicado; isso precisa ser reconfirmado antes de qualquer ação remota.

## Proteção de uso da IA

Todos os quatro recursos que chamam Workers AI no painel — geração de rascunhos, Assistente SEO, Radar de Oportunidades e comparação de produtos — compartilham o mesmo limite de **3 tentativas por hora** para o administrador. O contador atômico fica no D1; tentativas também contam quando o provedor falha, evitando ciclos de repetição que consumam a franquia. A migration `0005_ai_generation_rate_limit.sql` cria a tabela de controle; backups D1-only não incluem esse contador operacional. A migration `0006_rate_limit_retention.sql` adiciona índices para limpeza de hashes de IP e os endpoints de inscrição/login removem contadores com mais de 24 horas. Os endpoints de IA retornam HTTP 429 (`AI_GENERATION_RATE_LIMITED`) ao atingir o limite e exigem D1 configurado.

## Descadastro e envios automáticos de e-mail

As mensagens das sequências automáticas incluem link individual de cancelamento, assinado com HMAC-SHA256 e contendo apenas o ID do assinante. Abrir o link não altera o cadastro: a pessoa precisa confirmar o cancelamento no formulário. A confirmação marca o status como `unsubscribed` no D1, impedindo envios futuros das sequências. O token exige `ADMIN_SESSION_SECRET` com pelo menos 32 bytes e `SITE_URL` HTTPS válido. Se qualquer um desses requisitos estiver ausente ou inválido, o endpoint de processamento falha fechado antes de enviar mensagens.

O envio manual administrativo é uma ação separada e não faz parte do processamento de sequências descrito acima. A rota de envio manual aceita um destinatário por requisição e não adiciona automaticamente o link de descadastro; portanto, deve ser usada apenas para mensagens individuais/transacionais, nunca para disparos promocionais ou campanhas em massa. Para campanhas, usar um fluxo específico que inclua opt-out e controles de consentimento.

O Cron de sequências fica **desativado por padrão**. A ausência da variável `ENABLE_EMAIL_SEQUENCES` equivale a `false`. Só defina `ENABLE_EMAIL_SEQUENCES=true` no Worker depois de aprovar expressamente o início dos envios, validar remetente/domínio na Brevo, revisar as sequências e confirmar a lista de assinantes ativos e descadastrados. A chave `BREVO_API_KEY` sozinha não inicia envios automáticos.

O endpoint manual de envio administrativo continua exigindo sessão válida e ação explícita no painel.

## Variáveis e bindings

| Tipo | Nome | Obrigatoriedade / observação |
|---|---|---|
| Worker | `SITE_URL` | Configuração tipada aponta para a URL workers.dev planejada; confirmar domínio ativo após criar Worker. Deve ser HTTPS válido para links de descadastro e Cron. |
| Secret | `ADMIN_PASSWORD` | Obrigatório para login administrativo. |
| Secret | `ADMIN_SESSION_SECRET` | Obrigatório; mínimo de 32 bytes aleatórios. Também assina e valida links individuais de descadastro. |
| Secret | `CRON_SECRET` | Obrigatório para autorizar o endpoint de Cron. |
| Secret | `BREVO_API_KEY` | Opcional; somente se newsletter/sequências forem habilitadas. |
| Variable | `NEWSLETTER_SENDER_EMAIL` | Opcional; se ausente, o Cron usa o e-mail de contato configurado. |
| Variable | `NEWSLETTER_SENDER_NAME` | Opcional; se ausente, usa o nome do site. |
| Binding | `DB` | D1 `clickbanker-db`, ID acima. |
| Binding | `AI` | Workers AI; modelo `@cf/google/gemma-4-26b-a4b-it`. |
| Binding | `ASSETS` | Assets estáticos do Worker. |

Não inserir valores secretos no Git, em issues ou no chat. Não criar secrets com valores inventados.

## Checklist de preparação segura

### A. Conferir conta e recursos (somente leitura)

Em terminal local autenticado na conta Cloudflare dedicada ao ClickBanker:

```bash
npx cf auth whoami
npx cf d1 list
npx cf d1 migrations list 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
```

Confirmar a conta correta, o nome/ID do D1 e o histórico de migrations. Não executar `migrations apply` nesta conferência.

### B. Conferir o banco antes de migrar

- Fazer backup/exportação do D1 remoto antes de qualquer alteração.
- Confirmar se o banco está realmente vazio; não deduzir isso apenas do painel ou de arquivos JSON.
- Revisar as seis migrations e a ordem de aplicação.
- Se houver dados, interromper e planejar reconciliação/backup; não sobrescrever nem importar automaticamente.

A aplicação remota das migrations altera o banco e deve ocorrer em etapa separada, após conferência e backup:

```bash
npx cf d1 migrations apply 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
npx cf d1 migrations list 49dfbd55-83d5-4e9c-b855-5369f89fb0cb
```

### C. Configurar segurança

- Criar `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` (32 bytes ou mais) e `CRON_SECRET` com gerador seguro, diretamente no painel/CLI Cloudflare.
- Nunca colocar os valores em argumentos shell, arquivos versionados ou mensagens.
- Confirmar autenticação, cookie seguro, rate limit e bloqueio cross-origin antes de abrir acesso público.
- Configurar Brevo somente se o envio de newsletter for aprovado e remetente estiver verificado. Não ativar disparos para contatos reais durante teste.

### D. Confirmar Workers AI e limites

- Conferir disponibilidade do modelo na conta e a franquia/cota vigente antes de habilitar chamadas reais.
- Testar geração com conteúdo de teste e medir consumo.
- Não presumir gratuidade ilimitada; não habilitar cobrança ou serviços pagos sem autorização.

### E. Testes funcionais no Worker

Antes de produção, testar:
- login/logout, sessão, rate limit e proteção CSRF/origin;
- CRUD de artigos, produtos, landing pages, redirects e configurações;
- geração IA com falhas/timeout;
- backup e restauração em banco descartável;
- imagens HTTPS e assets estáticos, sem dependência de R2;
- Fluxo de descadastro: GET apenas exibe confirmação; POST altera o status para `unsubscribed`; link inválido/alterado é rejeitado;
- Cron com destinatário de teste e sem reativar contatos que cancelaram inscrição;
- importador legado em modo prévia, preservando a hospedagem de origem.

## Mídia e dados legados

- R2 não está provisionado nem faz parte da arquitetura atual.
- Upload administrativo retorna HTTP 410 e a rota antiga `/media/*` retorna HTTP 404.
- URLs de imagens externas HTTPS são preservadas, mas não copiadas para o backup D1-only v4.
- Arquivos de `public/` também não são incluídos no backup D1-only.
- Backups legados v2/v3 que dependem de R2 não são compatíveis com a restauração atual.
- Inventariar imagens antigas, conteúdo, produtos, landing pages, inscritos e histórico Brevo antes de migrar dados reais.
- Contatos com status cancelado não devem ser reativados automaticamente; exigir novo consentimento.

## Bloqueios antes de publicar

- [ ] Conta Cloudflare e Worker de destino reconfirmados.
- [x] Estado inicial do D1 confirmado vazio antes das migrations.
- [x] Migrations 0001–0006 aplicadas e verificadas na execução #3.
- [ ] Backup exportável configurado para alterações futuras com dados reais.
- [ ] Secrets obrigatórios criados no Worker correto.
- [ ] Cotas AI verificadas e teste funcional concluído.
- [ ] Integrações opcionais revisadas (Brevo, Amazon PA-API, Search Console).
- [ ] Dados e mídia legados inventariados e plano de preservação aprovado.
- [ ] Testes funcionais no Worker aprovados.
- [ ] Nenhum placeholder ou dependência de R2 restante.

## Operações não realizadas

Não foi publicado Worker, aplicado migration remota, importado dado real, alterado DNS, provisionado R2 ou habilitada cobrança. O merge à `main` não equivale a deploy.
