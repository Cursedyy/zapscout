# Identidade visual MiMo no painel (/mimo)

Ticket #66. Estudo do site https://mimoessepode.com.br/ (somente leitura, em 29/11/2026) e como o
painel aplica essa identidade.

## 1. O que o site usa

Loja Nuvemshop, tema "Rio". Valores lidos das variáveis CSS da página e das folhas de estilo do tema.

### Cores

| Uso no site                         | Variável do site                            | Hex       |
| ----------------------------------- | ------------------------------------------- | --------- |
| Fundo da página e do cabeçalho      | `--main-background`, `--header-background`  | `#f7f3e5` |
| Texto e ícones                      | `--main-foreground`, `--header-foreground`  | `#54270f` |
| Destaque e botão principal          | `--accent-color`, `--button-background`     | `#ff6a00` |
| Texto do botão principal            | `--button-foreground`                       | `#ffffff` |
| Faixa de avisos e rodapé            | `--adbar-background`, `--footer-background` | `#a3c5ae` |
| Texto da faixa de avisos            | `--adbar-foreground`                        | `#69321d` |
| Texto do rodapé                     | `--footer-foreground`                       | `#333333` |
| Etiquetas, faixas de título e preço | `--label-background`                        | `#ffd56b` |
| Texto das etiquetas                 | `--label-foreground`                        | `#54270f` |
| Sucesso                             | `--success`                                 | `#4bb98c` |
| Aviso                               | `--warning`                                 | `#dc8f38` |
| Erro                                | `--danger`                                  | `#dd7774` |

Bordas e textos secundários são o marrom `#54270f` com transparência (20%, 30%, 50%, 80%).

### Tipografia

- Títulos e corpo: `"Fredoka One", sans-serif` (`--heading-font`, `--body-font`), peso `400`
  (`--title-font-weight`). Google Fonts: `family=Fredoka+One:400,700`.
- Tamanhos: h1 28px, h2 24px, h3 20px; corpo 12px a 16px.
- Botões e etiquetas em maiúsculas, com `letter-spacing` de 1px a 2px.

### Logo

- Macaco sorrindo sobre o nome "MIMO" em laranja e "ESSE PODE!" em vermelho-alaranjado.
- PNG transparente 575x230, texto alternativo "MiMo. Esse Pode!".
- Origem: `https://acdn-us.mitiendanube.com/stores/007/396/347/themes/common/logo-878127386334306052-1792353476-11e18e56c882a4eb69415419da7b09b11792353477.png`

### Cantos, sombras, botões e cards

- Cantos: etiquetas 6px, imagens e balões 10px, etiquetas pequenas 12px, pílulas 15px e 18px,
  botão padrão 4px. As faixas de título e as etiquetas de preço têm forma de pílula.
- Sombras: o site é quase plano. As poucas que existem: `0 1px 6px rgba(0,0,0,.2)` e
  `0 4px 8px rgba(0,0,0,.08), 0 0 1px rgba(0,0,0,.12)`.
- Botão principal: fundo `#ff6a00`, texto branco, maiúsculas, `letter-spacing: 2px`, `padding: 13px`,
  ao passar o mouse `opacity: .8`. Botão secundário: borda e texto `#ff6a00`.
- Cards de produto: sem borda e sem sombra, sobre o fundo creme.

### Tom geral

Infantil, caloroso e simples: fundo creme, texto marrom, letras arredondadas, faixas amarelas,
verde suave nas bordas da página e laranja só nos pontos de ação. Frases curtas e afetuosas
("Novidades que nutrem", "Um MiMo para você").

## 2. Como o painel monta o visual

- Layout: `src/routes/_authenticated/mimo.tsx`. Coloca a classe `mimo-app` no layout e no `<html>`
  enquanto a área está aberta (cobre janelas e menus flutuantes).
- Tokens: `src/styles.css`. O bloco `.mimo-app, .mimo-tira` redefine as variáveis do shadcn/Tailwind
  (`--background`, `--primary`, `--sidebar` etc.). Os componentes `mimo-*` usam só essas variáveis.
- Antes do #66 o painel já usava laranja `#FC6C12`, marrom `#612808` e off-white `#FFFCF7`, com a
  fonte Inter e o nome "MiMo." escrito em texto.

## 3. O tema novo: `mimo-marca`

Tudo fica sob `[data-theme="mimo-marca"]`, no fim de `src/styles.css`.

| Token do painel        | Valor     | Origem                              |
| ---------------------- | --------- | ----------------------------------- |
| `--background`         | `#f7f3e5` | fundo do site                       |
| `--foreground`         | `#54270f` | texto do site                       |
| `--card`, `--popover`  | `#ffffff` | cards brancos para leitura de dados |
| `--primary`            | `#ff6a00` | botão do site                       |
| `--primary-foreground` | `#45200c` | marrom escurecido (ver contraste)   |
| `--accent`             | `#fbe6ae` | amarelo `#ffd56b` suavizado         |
| `--secondary`          | `#dee5d4` | verde `#a3c5ae` suavizado           |
| `--muted`              | `#ede7d8` | creme escurecido                    |
| `--muted-foreground`   | `#75503a` | marrom a 80% sobre o creme          |
| `--sidebar`            | `#cddcca` | verde `#a3c5ae` a 50% sobre o creme |
| `--ring`               | `#54270f` | foco em marrom                      |
| `--border`             | `#e3dbca` | marrom a 12% sobre o creme          |
| Página atual no menu   | `#ffd56b` | faixa amarela do site               |

- Fonte: Fredoka (família variável da "Fredoka One") em títulos, botões, abas e menu. O texto
  corrido e as tabelas continuam em Inter, porque a Fredoka One só tem um peso e cansa em tabelas.
- Logo do site no topo do menu (`public/mimo/logo-marca.png`, recortado sem as margens).
- Botões e abas em pílula; sombras curtas e quentes.

### Contraste (WCAG AA)

O laranja puro do site não passa em texto: branco sobre `#ff6a00` dá 2,87:1 e `#ff6a00` sobre o
creme dá 2,59:1. Por isso:

| Par                                                            | Contraste            |
| -------------------------------------------------------------- | -------------------- |
| Texto `#54270f` sobre creme `#f7f3e5`                          | 11,29:1              |
| Texto do botão `#45200c` sobre `#ff6a00`                       | 4,99:1               |
| Laranja de texto `#b34800` sobre creme                         | 4,92:1               |
| Texto secundário `#75503a` sobre creme                         | 6,38:1               |
| Menu `#54270f` a 80% sobre `#cddcca`                           | 5,45:1               |
| Página atual `#54270f` sobre `#ffd56b`                         | 8,95:1               |
| Sucesso `#2a7353`, aviso `#8f5410`, erro `#b03c38` sobre creme | 5,14 / 5,49 / 5,33:1 |

Decisões que fogem do site de propósito:

- Texto do botão principal é marrom escuro, não branco (AA).
- Botões não ficam em maiúsculas: alargaria os rótulos e quebraria barras de ação no celular.
- Sucesso, aviso e erro usam versões escurecidas das cores do site (AA em texto).

## 4. Chave de liga/desliga

Uma única chave: `MIMO_TEMA_MARCA` em `src/lib/mimo-tema.ts`, ligada por padrão.

- Para desligar: publicar com a variável de ambiente `VITE_MIMO_TEMA_MARCA=off`.
- Desligada, o layout não coloca `data-theme`, não carrega a Fredoka e volta a mostrar "MiMo." em
  texto. Nenhuma regra do tema se aplica e o painel fica igual ao anterior.
- Fora de /mimo nada muda: o atributo só existe enquanto o painel está aberto. Os formulários
  públicos (/revenda e outros) usam `mimo-app` sem `data-theme`.

## 5. Prints

Em `docs/mimo-identidade-visual-prints/`, antes e depois de Dashboard, Leads e Relatórios Omie.
Feitos com dados fictícios e o CSS do build; gráficos não aparecem.
