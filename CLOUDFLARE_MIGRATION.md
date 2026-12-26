# Migração para Cloudflare Workers

Este repositório está sendo adaptado do Vercel para Cloudflare em etapas. A branch de migração não deve ser publicada até que todos os módulos, configurações, uploads e fluxos operacionais tenham sido migrados e testados.

## Arquitetura de destino

- **Cloudflare Workers:** runtime SSR das páginas e APIs Astro.
- **Workers AI:** geração de texto no Worker por meio do binding `AI`; o modelo padrão pode ser trocado pela variável `AI_TEXT_MODEL`.
- **D1:** produtos, landing pages, cliques, leads, histórico de sequências, configurações operacionais, redirecionamentos e rate limits.
- **R2:** imagens e arquivos enviados pelo painel, com acesso público por `/media/*` e upload autenticado pelo painel.
- **Secrets do Worker:** ADMIN_PASSWORD, ADMIN_SESSION_SECRET, BREVO_API_KEY, CRON_SECRET, GSC_SERVICE_ACCOUNT_JSON e credenciais opcionais de afiliados. Nunca colocar esses valores em arquivos versionados.
- **Cron Triggers:** execução diária das sequências de e-mail pelo handler `scheduled` em `src/worker.ts`, com idempotência persistida em D1.
- **GitHub:** código e conteúdo público versionado quando isso fizer sentido; nunca leads, histórico de envio ou segredos.

## Geração de artigos com Workers AI

O Wrangler declara o binding `AI` e a variável `AI_TEXT_MODEL`. O modelo padrão inicial é `@cf/google/gemma-4-26b-a4b-it`; confirme disponibilidade e cota na conta antes de ativar o Worker.

A rota autenticada `POST /api/admin/plugins/ai/generate-draft` recebe os dados do formulário administrativo, gera artigos informacionais ou comerciais em português e devolve Markdown. O componente `AIPostGenerator` exibe o resultado em uma área editável e permite copiá-lo. O resultado é aberto no editor administrativo como rascunho. O editor permite revisar e salvar o artigo no CMS D1; a geração não publica automaticamente. A rota valida a sessão usando `ADMIN_SESSION_SECRET`, confere a origem quando o cabeçalho está presente, limita o corpo da requisição e rejeita o resultado quando alguma chamada ao modelo falha.

Workers AI tem uma franquia diária compartilhada de 10.000 Neurons; excedentes exigem plano Workers Paid e são cobrados conforme a tabela vigente. Não há geração de imagens habilitada nesta etapa. Imagens devem ser tratadas separadamente, com orçamento e armazenamento R2 definidos antes da integração.

## Recursos D1

As migrações SQL estão em `migrations/`. `0001_initial.sql` cria as tabelas de produtos, páginas de venda, cliques, inscritos, histórico de e-mails, configurações, redirecionamentos e rate limits. `0002_blog_posts.sql` cria o CMS de artigos em D1, incluindo conteúdo HTML, metadados, estado de rascunho e índices para listagens públicas. `0003_affiliate_products.sql` cria o catálogo afiliado e `0004_admin_login_rate_limit.sql` cria o rate limit persistente do login administrativo.

## Fluxos já conectados ao D1 nesta branch

- Catálogo administrativo de produtos ClickBank: leitura e gravação em D1; categorias são lidas de `app_settings` e imagens usam R2.
- Landing pages: painel usa `/api/admin/landing-pages`, com importação inicial do JSON legado e gravação em D1; `/lp/{slug}` usa SSR e consulta `landing_pages` + `products` no D1. Vínculos antigos com produtos inexistentes são preservados no JSON e ficam sem FK até serem corrigidos no painel.
- Configurações gerais: `ConfigEditor` usa `/api/admin/editor-data` e salva em D1; logo/favicon são enviados ao bucket R2.
- Barra promocional: `PromoBarEditor` salva `promoBar` via `/api/admin/editor-data`; `PromoBar.astro` lê a configuração no D1.
- Uploads do CMS, produtos, landing pages e imagens gerais usam a rota autenticada `/api/admin/media/upload` e R2, com pastas permitidas no bucket.
- Catálogo de afiliados Amazon: nova tabela `affiliate_products`; painel administrativo e renderizador público leem e gravam no D1. Preferências de afiliados ficam em `app_settings` (`affiliates`).
- Landing pages: painel e rota pública `/lp/{slug}` consultam a tabela `landing_pages` no D1; importação JSON inicial é idempotente. Imagens de depoimentos são enviadas ao R2.
- Configurações gerais do site: editor salva em `app_settings` no D1; logo e favicon usam upload autenticado para R2.
- Barra promocional: painel e componente público usam `app_settings` no D1.
- Configurações de Cookie Consent, Custom Code, Google Tag, Meta Pixel, SEO e Social Share usam `app_settings` no D1; componentes públicos leem as opções do D1 em tempo de requisição, com fallback legado sem gravar de volta no JSON.
- Dashboard administrativo do CMS lê artigos e configurações gerais das APIs D1, sem GitHub Contents API.
- Login administrativo usa rate limit persistente em D1 (10 tentativas por IP em janela de 15 minutos), armazenando somente hash do IP.
- `readData.ts` usa imports estáticos dos JSONs públicos de fallback; não importa `node:fs` ou `node:path` e não inclui os JSONs operacionais de leads, cliques ou envios.
- Assinatura AWS SigV4 da Amazon PA-API usa Web Crypto, sem `node:crypto`.
- Produtos: categorias vêm do D1; imagens do catálogo são enviadas ao R2.
- Consulta PA-API Amazon: `AMAZON_ACCESS_KEY` e `AMAZON_SECRET_KEY` são lidos somente dos Secrets do Worker; o painel não envia nem persiste essas chaves. O Associate Tag é obtido das configurações D1.
- CMS de artigos: listagem, criação, edição, renomeação e exclusão por APIs autenticadas usando D1. A busca pública consulta somente artigos publicados no D1 e preserva URLs antigas `/search/{termo}` pelo middleware.
- Autores, categorias, textos da página inicial, páginas Sobre e Contato, política de privacidade e termos de uso: leitura e gravação em `app_settings` no D1, com fallback/importação inicial dos JSONs legados. As páginas públicas de artigos, categorias, home e documentos legais consultam esses dados no D1. Fotos de autores são enviadas para R2. O editor salva o conteúdo e metadados em `blog_posts`; artigos publicados no D1 são lidos pelas páginas públicas de artigo, home, arquivo e categorias.
- Upload de capa e imagens inline: envio autenticado para o bucket R2 `clickbanker-uploads`; arquivos são servidos em `/media/*` com cache imutável e validação de tipo/tamanho.
- Redirecionamento afiliado `/go/{slug}`: consulta produtos e registra cliques em D1.
- Métricas administrativas de cliques: leitura em D1.
- Inscrição pública `/api/subscribe`: grava inscritos em D1, aplica limite por IP com hash e tenta sincronizar com Brevo quando o Secret está disponível.
- Painel de leads: lê inscritos ativos do D1.
- Processamento de sequências: lê inscritos e registra resultado por inscrito/sequência em D1; falhas podem ser reprocessadas e envios bem-sucedidos não são repetidos. O Worker encaminha o Cron Trigger diário `0 8 * * *` para `/api/cron/process-sequences` com `CRON_SECRET`.
- Estatísticas das sequências: agregadas a partir do histórico D1.
- Envio de teste/individual e conexão Brevo: usam `BREVO_API_KEY` do ambiente do Worker, não uma chave enviada pelo navegador ou gravada no repositório.

Os dados de inscritos e histórico deixam de ser gravados por esses fluxos em `subscribers.json` e `emailsSent.json`. Não há importação automática de arquivos antigos para D1 nesta etapa: qualquer migração de dados existentes deve ser revisada antes de executada.

## Secrets e variáveis esperadas pelos fluxos de newsletter

Configurar no ambiente Cloudflare antes de ativar as rotas:

- `ADMIN_PASSWORD`: senha usada somente para autenticar o administrador.
- `ADMIN_SESSION_SECRET`: segredo aleatório independente, com no mínimo 32 bytes, usado somente para assinar e validar sessões.
- `GSC_SERVICE_ACCOUNT_JSON` (JSON completo da conta de serviço do Google; nunca salvar no GitHub ou em `pluginsConfig.json`).
- `BREVO_API_KEY`: Secret da API Brevo.
- `CRON_SECRET`: Secret exigido no cabeçalho Bearer do endpoint de processamento.
- `BREVO_LIST_ID`: opcional; se ausente, a inscrição lê `brevoListId` da configuração `emailList` no D1.
- `NEWSLETTER_SENDER_EMAIL` e `NEWSLETTER_SENDER_NAME`: opcionais; sobrescrevem o e-mail/nome do remetente. Sem override, o Cron usa `siteConfig.contact.email` e `siteConfig.name` do D1.

A chave Brevo foi removida da interface de configurações para evitar que seja salva em `pluginsConfig.json`. O ID da lista não é uma credencial e pode permanecer na configuração pública.

## Catálogo e configurações de afiliados migrados para D1

A migração `0003_affiliate_products.sql` cria `affiliate_products`. A API administrativa `/api/admin/affiliate-products` importa o JSON legado na primeira leitura quando a tabela está vazia e grava o catálogo no D1. A rota `/api/admin/affiliate-settings` salva somente preferências não secretas em `app_settings`. O renderizador `AffiliateProducts.astro` consulta o catálogo e as preferências no D1 durante a renderização pública, mantendo JSON legado como fallback de migração.

As credenciais PA-API não podem ser armazenadas em `pluginsConfig.json`, no catálogo ou no navegador. A rota de importação usa exclusivamente os Secrets `AMAZON_ACCESS_KEY` e `AMAZON_SECRET_KEY`; o Associate Tag é lido de `app_settings`. Se os Secrets não estiverem configurados, a importação retorna indisponibilidade sem expor credenciais.

## Redirecionamentos administrativos migrados para D1

A rota `/api/admin/plugins/redirects` passou a ler e gravar diretamente na tabela `redirects` do D1. O middleware do Worker já consulta essa mesma tabela para aplicar os redirecionamentos nas requisições públicas.

- A API não lê nem grava mais `src/data/redirects.json`.
- A sincronização de `vercel.json` foi removida desse fluxo.
- A gravação substitui a lista em uma operação `batch` do D1.
- Entradas são validadas: origem interna, destino em caminho ou URL HTTP(S), códigos 301/302/307/308, origens únicas e limite de 500 regras.
- A rota retorna erro explícito se o binding `DB` não estiver configurado.

O teste de redirecionamento do painel usa o runtime Cloudflare. A renomeação de categorias atualiza os artigos no D1 e registra um redirect 301 no D1.

### Teste de redirecionamentos

A rota administrativa de teste foi adaptada para Cloudflare Workers:
- remove a dependência de `readDataFile` e do filesystem;
- usa `SITE_URL` do ambiente do Worker, com fallback para a origem da requisição;
- aceita somente caminhos internos e rejeita URLs externas, evitando que a ferramenta seja usada para fazer requisições arbitrárias a outros hosts;
- desativa cache na resposta.

A renomeação de categorias foi migrada para D1; ainda é necessário validar esse fluxo em uma instância real com banco provisionado.

## Limitações ainda pendentes

- O `database_id` do Wrangler é intencionalmente um placeholder e precisa ser substituído pelo ID real do D1 antes de qualquer deploy.
- O projeto usa `package-lock.json` e `npm ci` no CI; o lockfile Bun não é usado nesta migração.
- A validação `wrangler deploy --dry-run` confirmou os bindings declarados (D1, R2, AI e ASSETS); ainda falta validar o runtime e as permissões com recursos reais.
- O workflow de validação executa `astro build` e `wrangler deploy --dry-run` para validar o bundle Worker; os resultados devem ser conferidos no GitHub Actions para cada novo HEAD antes de merge.
- As definições de sequências e configurações públicas do remetente já são lidas do D1; a chave Brevo permanece em Secret. Os JSON versionados são apenas fallback inicial.
- O handler `scheduled` e o Cron `0 8 * * *` já estão declarados no Worker; `CRON_SECRET`, D1 e Brevo precisam estar provisionados antes de ativar em produção.
- API genérica `/api/admin/github` desativada (HTTP 410); as telas migradas usam endpoints tipados D1/R2.
- Backup ZIP foi reimplementado no formato v2: exporta artigos do D1 e imagens referenciadas do R2; a importação valida manifesto, caminhos, formatos, tamanhos e conflitos antes de gravar em D1/R2. O painel de backup voltou a ficar ativo.
- Importador WordPress: parser XML continua no navegador; API importa categorias/autores em `app_settings`, posts em `blog_posts` e até quatro imagens por lote para R2 quando a origem permite (8 MB por imagem e 30 MB por lote). URLs de imagem que não podem ser baixadas permanecem externas; hosts locais/IPs, redirects e formatos não permitidos são rejeitados.
- Configuração `vercel.json` removida após migrar o cron para Cloudflare Scheduled Handler e o rewrite de busca para middleware Astro. O deploy manual via Vercel foi removido; o pipeline de GitHub Actions é o provedor de build/deploy planejado. O painel informa onde acompanhar as Actions; o endpoint de deploy não aciona mais hooks Vercel.
- Os módulos utilitários antigos `src/lib/repoIo.ts`, `src/lib/adminApi.ts`, `src/plugins/_server.ts` e o importador WordPress legado baseado em filesystem/GitHub foram removidos. O painel Search Console usa D1 + Secret Cloudflare; a assinatura JWT foi migrada para Web Crypto.
- A geração com Workers AI cria rascunhos; o editor salva artigos em D1. As rotas públicas consultam artigos publicados em D1 e preservam fallback para conteúdo legado.
- O workflow `Validate Cloudflare build` executa `npm install`, `astro build` e `wrangler deploy --dry-run` em pushes da branch e pull requests para `main`.
- A geração de imagens não está habilitada nesta etapa.
- Nenhuma migração de dados pessoais legados foi executada.
- Este PR não é deployável nem deve ser publicado até provisionar D1/R2, aplicar as migrações, conferir/importar dados legados, configurar Secrets e validar D1/R2/Workers AI e importação WordPress no Worker real.


## Inventário da origem legada — verificação em 26/12/2026

Esta verificação consultou o histórico Git dos arquivos no branch `main` e o código das rotas antigas. Ela descreve somente o que está versionado no GitHub; não equivale a uma consulta ao ambiente de produção Vercel nem à conta Brevo.

| Arquivo legado | Evidência no GitHub | Tratamento na migração |
|---|---|---|
| `src/data/products.json` | Última alteração registrada em 08/06/2026; contém seis registros de catálogo que aparentam ser dados de demonstração. | Não importar automaticamente como catálogo real. |
| `src/data/landingPages.json` | Última alteração registrada em 01/06/2026; contém duas páginas com conteúdo de exemplo/incompleto. | Não publicar/importar automaticamente; conferir vínculos e conteúdo. |
| `src/data/affiliateProducts.json` | Apenas o commit inicial, com array vazio. | Aguardar exportação da origem ou conferência manual. |
| `src/data/subscribers.json` | Apenas o commit inicial, com array vazio; não há commits posteriores desse arquivo no histórico consultado. | Não concluir que não existem contatos: verificar a lista Brevo e eventual exportação da origem. |
| `src/data/emailsSent.json` | Apenas o commit inicial, com array vazio; não há commits posteriores desse arquivo no histórico consultado. | Histórico de envios não confirmado; não recriar nem presumir envios. |

### Como a versão antiga persistia os dados

- O painel antigo de produtos e landing pages lia e gravava JSON pelo endpoint GitHub Contents API.
- A inscrição pública tentava gravar `subscribers.json` pelo mesmo mecanismo e, se configurado, sincronizava o contato com a Brevo.
- O Cron antigo lia `subscribers.json` e `emailsSent.json`, e tentava persistir o histórico de envios no GitHub.
- O código antigo também permitia modo local quando as credenciais GitHub não estavam configuradas; esse modo não oferece persistência durável garantida em hospedagem serverless.

A ausência de commits de inscritos/histórico significa que não encontramos evidência de gravação persistente desses arquivos no GitHub. Não permite concluir se a sincronização Brevo ocorreu, se há contatos na conta externa ou se existiu outro armazenamento no ambiente antigo.

### Checklist obrigatório antes da troca

1. Exportar produtos e landing pages do ambiente antigo, se ainda houver dados reais no painel; comparar com os JSONs versionados e excluir conteúdo demonstrativo.
2. Exportar contatos diretamente da lista Brevo usada pelo site, se ela existir; conferir consentimento, status e origem antes de importar.
3. Obter o histórico de envios disponível no provedor, se necessário. O histórico antigo em JSON não está preservado no GitHub.
4. Gerar um backup integral do D1/R2 de destino antes de qualquer importação posterior.
5. Importar em modo de prévia, comparar contagens e conflitos, e só então aplicar. Não apagar nem desativar a origem durante a conferência.
6. Registrar contagens de origem e destino para artigos, produtos, páginas, configurações, inscritos e histórico de envios.
7. Só autorizar a mudança de DNS/produção depois de validar os dados e os fluxos de leitura/escrita no ambiente Cloudflare real.

**Limite desta auditoria:** não foi possível consultar Secrets/variáveis privadas do Vercel, o banco ou armazenamento externo da hospedagem antiga, nem a conta Brevo. Nenhum contato, segredo ou dado de produção foi acessado ou alterado nesta verificação.

## Provisionamento (somente após concluir a migração)

1. Criar o banco D1 `clickbanker-db` na conta Cloudflare.
2. Criar o bucket R2 `clickbanker-uploads` (binding `MEDIA`, já declarado em `wrangler.jsonc`).
3. Preencher os identificadores reais no arquivo de configuração do Worker.
4. Aplicar todas as migrações com `wrangler d1 migrations apply clickbanker-db --remote` (`0001` a `0004`).
5. No painel administrativo, abrir Afiliados para importar o catálogo JSON legado para `affiliate_products`; abrir CMS e usar **Importar antigos** para copiar artigos para D1; a operação ignora slugs que já existem.
6. Configurar os Secrets e variáveis descritos acima, incluindo `AMAZON_ACCESS_KEY` e `AMAZON_SECRET_KEY` somente se a importação PA-API for utilizada, e `GSC_SERVICE_ACCOUNT_JSON` se o Search Console for usado.
7. Configurar `CRON_SECRET`, permissões de R2 e as credenciais de e-mail; o agendamento diário já está declarado no Wrangler.
8. Executar os testes de build, rotas públicas, autenticação, newsletter, tracking e painel antes de autorizar deploy.

## Segurança e dados existentes

- Não usar GitHub Contents API como banco para e-mails ou dados pessoais.
- Não migrar automaticamente dados pessoais de arquivos versionados para produção sem revisão e autorização.
- Não inserir tokens, service-account JSON ou chaves em `pluginsConfig.json`.
- O deploy permanece bloqueado até substituir os placeholders, provisionar D1/R2, aplicar as migrações e validar o runtime Cloudflare com os recursos reais.

### Segurança operacional adicional

- Login administrativo: a tabela `admin_login_attempts` (migração `0004`) registra tentativas por hash SHA-256 do IP, com janela de 15 minutos e bloqueio após 10 tentativas. O endpoint exige D1, `ADMIN_PASSWORD` e `ADMIN_SESSION_SECRET` (mínimo 32 bytes); sem esses recursos, retorna indisponibilidade em vez de desativar silenciosamente a proteção.
- CSRF: requisições mutáveis para `/api/admin` exigem o cabeçalho `Origin` igual à origem da requisição recebida pelo Worker.
- Cron: o handler agendado não usa mais domínio de exemplo. Exige `SITE_URL` HTTPS real e `CRON_SECRET`; se estiverem ausentes ou inválidos, a execução falha explicitamente sem chamar um destino fictício.

### Valores iniciais do site

O arquivo `src/data/siteConfig.json` não deve conter domínio, e-mail, telefone, endereço ou perfis sociais de demonstração. Preencha esses dados no painel somente depois de definir os dados reais do projeto. Antes do deploy, configure também `SITE_URL` com o domínio HTTPS definitivo; não publique usando `example.com`.

### Segredo de administração

A senha e a chave de assinatura são independentes: `ADMIN_PASSWORD` autentica o login; `ADMIN_SESSION_SECRET` assina os cookies de sessão e deve conter pelo menos 32 bytes aleatórios gerados por fonte criptograficamente segura. Configure ambos como Secrets no Cloudflare, nunca os versione e não reutilize senhas pessoais. Ao migrar, defina os dois novos Secrets antes de ativar a versão; sessões antigas serão invalidadas e será necessário entrar novamente.


## Preservação e migração de dados — checklist obrigatório

- O backup ZIP v2 é **somente editorial**: contém artigos do D1 e imagens referenciadas no R2. Não inclui produtos ClickBank, catálogo afiliado, landing pages, leads, histórico de e-mails, sequências, redirects ou configurações. Não usar esse ZIP como backup integral do site.
- O importador WordPress envia lotes de até 10 artigos; a API limita cada requisição a 6 MB por leitura em streaming. Até quatro imagens distintas por lote são copiadas ao R2, com limite de 8 MB por imagem e 30 MB acumulados. Erros por artigo são devolvidos no relatório, e registros já existentes são ignorados.
- A importação de backup ZIP limita a requisição multipart a 26 MB por leitura em streaming, o arquivo ZIP a 25 MB, o manifesto a 50 MB, artigos/imagens a 1.000 cada, conteúdo editorial a 20 MB e o conjunto descompactado a 50 MB. Entradas fora de `manifest.json` e `media/`, caminhos inválidos e tipos de imagem não permitidos são rejeitados.
- Os arquivos `src/data/products.json` e `src/data/landingPages.json` foram esvaziados no commit de 25/12/2026 para remover produtos e landing pages demonstrativos não verificados. Isso não comprova que o ambiente Vercel/produção esteja vazio; não substituir dados operacionais reais por esses arquivos.
- Os arquivos versionados `subscribers.json` e `emailsSent.json` estão vazios no branch de migração. Como a versão anterior também podia armazenar registros via GitHub Contents API, o estado real de leads e envios precisa ser conferido na origem antes do corte. Dados pessoais não serão importados automaticamente sem revisão específica.
- Antes do corte, gerar inventário e export seguro dos dados existentes na origem: produtos, landing pages, posts, categorias/autores, configurações, redirects e ativos de mídia. Para leads e histórico de e-mails, definir separadamente se devem ser migrados e como proteger/descartar cópias antigas. Conferir contagens e amostras após importar para D1/R2; manter a origem intacta até a validação final.


## Especificação do backup integral (próxima etapa de implementação)

O backup editorial v2 existente não deve ser chamado de backup integral. A próxima versão operacional será separada e identificada como **backup integral v1**, para não quebrar a compatibilidade do ZIP editorial atual.

### Conteúdo que deverá ser preservado

- **D1 — conteúdo e operação:** `products`, `landing_pages`, `clicks`, `subscribers`, `email_sequence_sends`, `app_settings`, `redirects`, `blog_posts` e `affiliate_products`.
- **R2 — mídia:** todos os objetos pertencentes às pastas permitidas `blog/`, `images/`, `products/`, `avatars/` e `site/`, não apenas imagens referenciadas por artigos. O inventário deve percorrer todas as páginas do cursor R2 e registrar chave, tamanho, MIME, ETag e metadados HTTP.
- **Manifesto:** versão do formato, data UTC, versão das migrações, contagens por tabela e por pasta, tamanho total, lista de objetos e hashes SHA-256 dos arquivos incluídos. A restauração deve verificar hashes antes de gravar.

### O que nunca deve entrar no arquivo

- Secrets e variáveis de ambiente: `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `CRON_SECRET`, `BREVO_API_KEY`, credenciais Google, Amazon e quaisquer tokens.
- Cookies, sessões, hashes de IP, rate limits e tentativas de login (`subscribe_rate_limits` e `admin_login_attempts`).
- Arquivos de configuração local, logs do Worker ou credenciais de provedores.
- Valores secretos eventualmente encontrados em configurações legadas. `app_settings` deve ser exportada por allowlist de chaves funcionais e passar por sanitização recursiva de campos com nomes como `password`, `secret`, `token`, `apiKey`, `privateKey` e equivalentes. Se uma configuração não puder ser sanitizada com segurança, ela deve ser omitida e registrada no relatório, nunca exportada integralmente por padrão.

### Proteção dos dados pessoais

A tabela `subscribers` contém e-mails e outros dados de contato. O backup integral será uma operação administrativa autenticada, com `Cache-Control: no-store`, sem links públicos ou cópias no GitHub. A interface deverá avisar que o arquivo contém dados pessoais e exigir confirmação explícita antes de exportar. A cópia baixada deverá ser armazenada pelo administrador em local privado e protegida; não enviar esse arquivo pelo chat.

### Restauração segura

1. A restauração começa em **prévia**, sem escrever no D1 ou R2. Mostra versão, contagens, registros novos/existentes, conflitos, objetos ausentes e tamanho estimado.
2. O modo padrão é **não sobrescrever**. Registros existentes são preservados; qualquer opção de substituir dados precisa ser escolhida explicitamente e exibida por tabela.
3. Antes da aplicação, validar versão, esquema, nomes de tabela, colunas permitidas, tipos, limites, slugs, chaves R2, MIME, tamanhos e todos os hashes. Rejeitar entradas extras, caminhos com `..`, barras invertidas, nomes de arquivo não permitidos e arquivos executáveis.
4. Aplicar dados em ordem compatível com as chaves estrangeiras: produtos antes de landing pages; inscritos antes do histórico de envios. Usar batches D1 limitados e operações idempotentes. Não apagar tabelas inteiras como atalho de restauração.
5. Restaurar mídia para R2 apenas depois da validação integral; manter relatório de cada objeto e de cada linha D1 criada, ignorada ou atualizada.
6. Se ocorrer falha parcial, interromper e mostrar exatamente o que foi aplicado. Não alegar rollback global: D1 e R2 não compartilham uma transação distribuída. A restauração deve ser retomável e produzir relatório de reconciliação.
7. Nunca restaurar Secrets, rate limits, sessões ou tentativas de login. As credenciais do ambiente de destino são configuradas separadamente no Cloudflare.

### Consistência e limites

- Antes de exportar, pausar operações administrativas de escrita e o Cron, ou implementar um bloqueio de manutenção compartilhado por todas as rotas mutáveis. Sem isso, consultas sequenciais a D1 e paginação R2 podem capturar momentos diferentes.
- A exportação deve ser limitada por número de linhas, quantidade de objetos, tamanho total e tempo de execução; se exceder os limites, falhar explicitamente e orientar exportação em lotes, sem gerar um ZIP truncado.
- Não manter todo o conteúdo de D1/R2 em memória nem prometer arquivos arbitrariamente grandes. Avaliar exportação por partes e checksum por parte; o formato e os limites precisam ser testados no runtime Workers real.
- O backup editorial v2 continuará separado e compatível. O novo backup integral não deverá alterar seu contrato nem reutilizar o manifesto v2.
- O teste de restauração deverá ocorrer primeiro em D1/R2 descartáveis, com contagem antes/depois e verificação de hashes. Só depois será permitido usar o fluxo em dados reais.

**Estado:** esta seção define escopo e critérios de aceitação; ainda não implementa nem disponibiliza backup integral ou restauração. O endpoint atual continua sendo apenas editorial v2. Nenhuma tabela, mídia ou dado real foi exportado, restaurado ou alterado por esta documentação.
