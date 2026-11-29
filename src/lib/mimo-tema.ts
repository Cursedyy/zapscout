/**
 * Chave única do tema "identidade do site" no painel /mimo (ticket #66).
 * Ligado por padrão. Para voltar ao visual anterior, publique com
 * VITE_MIMO_TEMA_MARCA=off: o painel deixa de receber data-theme, o logo e a
 * fonte da marca, e nenhuma regra de [data-theme="mimo-marca"] se aplica.
 */
export const MIMO_TEMA_MARCA: boolean = import.meta.env.VITE_MIMO_TEMA_MARCA !== "off";

/** Valor de data-theme no escopo do painel; undefined não renderiza o atributo. */
export const TEMA_MIMO: "mimo-marca" | undefined = MIMO_TEMA_MARCA ? "mimo-marca" : undefined;

/** Fredoka: família variável da "Fredoka One" usada no site. */
export const FONTE_MARCA_URL =
  "https://fonts.googleapis.com/css2?family=Fredoka:wght@400;500;600;700&display=swap";
