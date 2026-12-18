export type ParteEstudo = { texto: string; fontes: number[] };
export type LinhaEstudo = {
  tipo: "titulo" | "item" | "paragrafo";
  partes: ParteEstudo[];
  /** Algum trecho traz R$, % ou volume sem fonte ligada: a tela avisa em vez de esconder. */
  semFonte: boolean;
};
export type EstudoMercado = { linhas: LinhaEstudo[]; fontes: { titulo: string; url: string }[] };

type BlocoTexto = {
  type: string;
  text?: string;
  citations?: { type: string; url?: string; title?: string | null }[] | null;
};

const INICIO_ESTUDO = /^#+\s*Resumo/m;
const NUMERO_DE_MERCADO = /R\$\s?\d|\d\s?%|\d\s?(mil|milh|bi\b|bilh|p\.p|tonelada)/i;

const linkValido = (url: string) => /^https?:\/\//i.test(url) && URL.canParse(url);

/** Monta o estudo a partir do título "Resumo" (mesmo com busca no meio do texto), ligando cada trecho às suas fontes. */
export function montarEstudo(blocos: BlocoTexto[]): EstudoMercado {
  const inicio = blocos.map((b) => INICIO_ESTUDO.test(b.text ?? "")).lastIndexOf(true);
  const ultimaBusca = blocos.map((b) => b.type).lastIndexOf("web_search_tool_result");
  const fontes: EstudoMercado["fontes"] = [];
  const linhas: ParteEstudo[][] = [[]];
  for (const bloco of blocos.slice(inicio >= 0 ? inicio : ultimaBusca + 1)) {
    if (bloco.type !== "text" || !bloco.text) continue;
    const numeros: number[] = [];
    for (const c of bloco.citations ?? []) {
      if (c.type !== "web_search_result_location" || !c.url || !linkValido(c.url)) continue;
      let i = fontes.findIndex((f) => f.url === c.url);
      if (i < 0)
        i = fontes.push({ titulo: c.title?.trim() || new URL(c.url).hostname, url: c.url }) - 1;
      if (!numeros.includes(i + 1)) numeros.push(i + 1);
    }
    const texto = bloco.text.slice(Math.max(0, bloco.text.search(INICIO_ESTUDO)));
    texto.split("\n").forEach((texto, i) => {
      if (i > 0) linhas.push([]);
      if (texto)
        linhas[linhas.length - 1].push({ texto: texto.replace(/\*\*/g, ""), fontes: numeros });
    });
  }
  return {
    fontes,
    linhas: linhas.flatMap((partes): LinhaEstudo[] => {
      const inteiro = partes.map((p) => p.texto).join("");
      if (!inteiro.trim()) return [];
      const marca = inteiro.match(/^\s*(#+|[-•*])\s+/);
      const tipo = !marca ? "paragrafo" : marca[1].startsWith("#") ? "titulo" : "item";
      let cortar = marca?.[0].length ?? 0;
      const limpas = partes.flatMap((p) => {
        const texto = p.texto.slice(cortar);
        cortar = Math.max(0, cortar - p.texto.length);
        return texto ? [{ ...p, texto }] : [];
      });
      return [
        {
          tipo,
          partes: limpas,
          semFonte:
            tipo !== "titulo" &&
            partes.some((p) => p.fontes.length === 0 && NUMERO_DE_MERCADO.test(p.texto)),
        },
      ];
    }),
  };
}
