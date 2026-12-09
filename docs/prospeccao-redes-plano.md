# Plano: disparo para as redes homologadas (fechado em 08/12/2026)

## Resumo
Usar a "Prospecção em massa" que já existe em /mimo/carteira, com os 2 chips antigos a 10 envios/dia cada.
A IA Haiku conduz até o link de pedido. O pedido entra como "aguardando pagamento" e o financeiro assume.
Substitui a versão anterior e o Plan-rag-franqueados.md. Não criar fila nova.

## Números (celulares únicos)
| Rede | Na Carteira | Novos, do site oficial |
|---|---|---|
| Mundo Verde | 132 | - |
| Bio Mundo | 1 | 131 |
| Cia da Saúde | 12 | 81 |
| Divina Terra | 10 | site não lista lojas |
| Fitland | 5 | site não lista lojas |
| Total | 160 | 212 |

Outros 395 celulares são de unidades sem rede: fora desta rodada.
Os 212 ainda não estão na Carteira nem foram testados no WhatsApp.

## O que já existe
Fila, limite diário por número, seg-sex 9h-18h, intervalo mínimo de 6 min com sorteio, um envio por telefone,
sem repetição de envio incerto, pausa se o chip desconectar, variação de texto {a|b}, registro na Carteira,
link público de pedido (7 dias, uso único, mínimo R$ 1.500).

## O que falta
- Migração 0073: não estava aplicada em 01/12; conferir na aba.
- A fila recusa o número do agente, então a IA não atende hoje nos chips de disparo.
- Link de pedido só é gerado por usuário logado; a IA não consegue gerar.
- Follow-up de 7 dias e bloqueio por SAIR não existem na prospecção.
- Fixo é recusado pela fila e não há checagem de WhatsApp.

## Fases
### 1. Piloto Mundo Verde (sem código)
- Aplicar 0073 se a aba pedir; conectar os 2 chips com finalidade "Entrada".
- Duas campanhas Mundo Verde, uma por chip, limite 10, divididas por UF.
- Respostas com vendedor até a fase 3. Cerca de 7 dias úteis.

### 2. Números novos (paralelo)
- Casar numeros-encontrados-redes.csv com as unidades por cidade e endereço; revisão humana dos ambíguos.
- Importador de contatos idempotente, sem sobrescrever edição da equipe.
- Checagem de WhatsApp via uazapi (endpoint a confirmar) e liberação de fixos válidos na fila.
- Divina Terra e Fitland: Google Maps (Apify/SerpAPI já no código) e pedido às franqueadoras.

### 3. IA nos chips
- Agente atende respostas de prospecção (Haiku), sem usar os chips no atendimento principal.
- Geração do link pelo servidor, vinculada ao lead; passagem ao vendedor forçada em código.
- Acesso às conversas: manter administrador/gestor.

### 4. Follow-up e rampa
- SAIR suprime em definitivo, conferido antes de cada envio.
- Um follow-up em 7 dias, só sem resposta, dentro do limite diário.
- Aumentar só após uma semana sem bloqueio; depois entram os chips novos.

## Testes
Fase 1: primeiro envio conferido em "Ver envios". Fases 2 a 4: PGlite com dados fictícios para importação repetida,
SAIR, limite e follow-up único; agente sem resposta gera passagem; link nunca duplica pedido.

## Parar tudo se
Qualquer restrição de chip, ou 2 falhas seguidas (hoje conferência manual).

## Onde paramos (08/12/2026)

- PR #289 (exportar a Carteira em CSV) mesclado e publicado.
- 159 celulares ligados a unidades (100 Bio Mundo, 59 Cia da Saúde); ainda não gravados no banco.
- Textos em `prospeccao-redes-textos.md`, aguardando aprovação.
- Nada foi enviado.

Próximos passos:

1. Aprovar os textos.
2. Rodar `ligar-numeros-carteira.sql` no SQL Editor do Supabase (esperado: `numeros_ligados: 159`).
3. Conferir se a aba Prospecção em massa pede a migração 0073.
4. Conectar os 2 números em WhatsApp > Números comerciais, finalidade Entrada.
5. Pedir à Fitland e à Divina Terra a lista de lojas com WhatsApp.

O SQL e os CSVs têm telefones reais: ficam só no computador do responsável (`Desktop/MiMo`),
nunca neste repositório público.
