# Migração para Cloudflare Workers — estado atual

Este documento descreve a implementação atual da branch `feat/cloudflare-workers-ai-content`. Para os bloqueios e a sequência operacional antes de publicar, consulte [`CLOUDFLARE_PRODUCTION_PREFLIGHT.md`](./CLOUDFLARE_PRODUCTION_PREFLIGHT.md).

## Arquitetura atual

- **Cloudflare Workers:** runtime SSR para páginas e APIs Astro.
- **D1:** CMS, produtos, afiliados, landing pages, configurações, inscritos, sequências, cliques e redirecionamentos.
- **Workers AI:** geração de artigos como rascunhos, com revisão e salvamento manual no editor.
- **Assets estáticos:** arquivos do diretório `public/` são servidos pelo binding `ASSETS`.
- **Imagens externas:** URLs HTTPS públicas, validadas antes de salvar; não são baixadas nem copiadas pelo sistema. O adapter usa `imageService: 'passthrough'`; o site não usa otimização Astro/Sharp e serve imagens diretamente.
- **Sem R2:** nenhum bucket é necessário ou provisionado nesta configuração. Upload administrativo retorna HTTP 410 e a antiga rota `/media/*` retorna HTTP 404.
- **Secrets do Worker:** `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` e `CRON_SECRET` são necessários para as funções administrativas e agendadas. Nunca versionar seus valores.
- **Cron Triggers:** a fila de sequências é processada a cada 15 minutos. Cada execução limita-se a três envios (teto teórico de 288 por dia em execução contínua), com elegibilidade consultada em lote no D1; a mesma combinação assinante/sequência reutiliza uma chave de idempotência da Brevo. Falhas ambíguas (timeout/5xx) ficam marcadas para reconciliação; erros permanentes não são repetidos automaticamente e respostas 429 podem ser tentadas novamente. Se a lista crescer acima desse volume, a fila poderá acumular e o lote só deve ser ampliado após medir duração e CPU no Worker de teste.

## Recursos implementados

- Astro 5 com adapter Cloudflare Workers e SSR.
- Painel administrativo com autenticação HMAC-SHA256, cookies `HttpOnly`/`Secure`, rate limit de login persistido em D1 e bloqueio de escritas cross-origin.
- CMS de artigos, categorias, autores, páginas institucionais, produtos, afiliados, landing pages, redirects e configurações.
- Workers AI para geração de rascunhos, Assistente SEO, Radar de Oportunidades e comparador editorial de produtos. A IA não publica automaticamente.
- Importador WordPress: processa XML no navegador e grava conteúdo no D1. Preserva URLs HTTPS externas das imagens; não baixa arquivos.
- Upload de imagens removido das telas de artigos, produtos, autores, logo/favicon e landing pages. Use URLs HTTPS ou assets em `public/`.
- Sanitizador HTML permite imagens HTTPS públicas e caminhos estáticos seguros; bloqueia esquemas não HTTPS, credenciais, caminhos ambíguos, Base64 e o legado `/media/`.
- Backup/restauração D1-only v4, com manifesto, SHA-256, prévia, limites, validação de esquema e política de conflitos. O ZIP não inclui imagens externas, assets estáticos, Secrets nem tabelas temporárias de rate limit.
- Backups antigos v2/v3 que dependem de objetos R2 não são compatíveis com a configuração atual sem R2. Não tente restaurá-los neste ambiente.

## Estado da infraestrutura

- Conta Cloudflare dedicada e subdomínio `ihsantosbitcoin.workers.dev` confirmados.
- D1 `clickbanker-db` criado, mas ainda vazio e sem migrations remotas aplicadas.
- `wrangler.jsonc` declara D1, Workers AI e assets estáticos; não declara binding R2.
- `SITE_URL` contém o endereço planejado `https://clickbanker.ihsantosbitcoin.workers.dev`, que ainda não está ativo porque o Worker não foi publicado.
- Workers AI e seus limites devem ser verificados na conta Cloudflare antes de uso real. Não presumir capacidade ilimitada ou ausência de cobrança fora das franquias aplicáveis.
- Nenhum dado real foi importado e a hospedagem de origem deve permanecer intacta até inventário e reconciliação.

## Validação automatizada

O workflow `Validate Cloudflare build` executa instalação pelo lockfile, migrations D1 locais, smoke test do esquema, round-trip do backup D1-only, teste do sanitizador no runtime Workers, build Astro e validação do bundle Worker com dry-run. A aprovação de CI não substitui testes funcionais no Worker real.

## Limitações e próximos passos

1. Concluir CI do HEAD atual e revisar qualquer falha.
2. Fazer inventário de conteúdo e imagens da hospedagem anterior, especialmente URLs legadas `/media/*`. Não migrar ou reescrever conteúdo automaticamente.
3. Confirmar dados de inscritos e histórico na Brevo/origem antes de decidir importação. Contatos que já cancelaram inscrição não são reativados automaticamente; implementar um fluxo explícito de nova confirmação antes de permitir reentrada.
4. Gerar os Secrets no ambiente Cloudflare correto, sem colocá-los no Git ou no chat.
5. Revisar migrations e confirmar o destino D1 antes de qualquer aplicação remota.
6. Testar login, CRUD, IA, importadores, backup, Cron e mídia estática/externa no Worker de teste.
7. Só então decidir merge e deploy.

## Operações explicitamente não executadas

Não houve provisionamento R2, ativação de cobrança, aplicação de migrations remotas, importação de dados reais, merge ou deploy. O PR #4 permanece aberto e em rascunho.
