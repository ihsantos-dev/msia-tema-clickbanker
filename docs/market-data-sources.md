# Fontes de dados do Radar de Inteligência

Este documento separa fontes públicas de tendências de catálogos comerciais autenticados. O ClickBanker não deve apresentar estimativas da IA como métricas verificadas.

## Regras de evidência

- Cada registro deve guardar fonte, URL de origem, horário da coleta e região/mercado consultado.
- Diferenciar: dado observado, estimativa publicada pela própria fonte e análise gerada por IA.
- Não tratar tendência em alta como volume absoluto de buscas, demanda de compra ou vendas.
- Não tratar ClickBank Gravity como volume de busca. É uma métrica própria do marketplace ligada à atividade recente de afiliados.
- Não inventar preço, comissão, conversão, avaliações, tráfego, estoque ou disponibilidade.
- Sem acesso autorizado ao catálogo, exibir apenas ideias de mercado e estado de conexão — nunca inventar ofertas.

## Fontes e limitações conhecidas

| Fonte | Dados que pode fornecer | Acesso / limitação |
|---|---|---|
| Google Trends Trending Now RSS | Assuntos em alta, região, janela de coleta e tráfego aproximado publicado no feed | Público; não fornece volume absoluto nem lista de produtos |
| ClickBank Affiliate Marketplace | Ofertas, métricas do marketplace, condições de afiliação | Marketplace de afiliados exige login. A API Products documentada gerencia produtos da conta do vendedor e não é uma API pública de busca de ofertas para afiliados |
| Hotmart Affiliate Market | Produtos disponíveis para afiliação e indicadores próprios do marketplace | Área de afiliados exige conta; APIs exigem credenciais criadas na Hotmart |
| Digistore24 Marketplace | Ofertas disponíveis para afiliados e informações de parceria | Marketplace de afiliados; API da conta requer chave |
| Amazon Brasil | Itens, título, imagens, preço e outros campos permitidos pela PA-API | Requer conta Amazon Associados elegível, credenciais e Partner Tag |
| eBay Browse API | Anúncios de produtos físicos, preço e metadados do anúncio | Requer cadastro de desenvolvedor e token OAuth; observar termos de uso e restrições |

## Estratégia de implementação

1. Descoberta sem cadastro: tendências e sinais públicos para identificar mercados e categorias a investigar.
2. Enriquecimento: fontes públicas adicionais com licença/termos compatíveis.
3. Catálogos conectados: adaptadores opcionais por plataforma, com credenciais armazenadas somente em Secrets e nunca expostas ao navegador.
4. Comparação: normalizar os dados observados e indicar campos ausentes; não comparar métricas incompatíveis.
5. Recomendação: pontuação explicável, com peso de evidência e penalidade explícita para dados ausentes.

## Estado da primeira entrega

- Implementado: leitura do RSS público Google Trends para regiões suportadas.
- Implementado: aviso no painel de que tendências não são métricas de vendas nem volume absoluto.
- Informativo: requisitos de acesso dos catálogos ClickBank, Hotmart, Digistore24, Amazon e eBay.
- Ainda não implementado: consultas reais aos catálogos comerciais e importação de ofertas.
