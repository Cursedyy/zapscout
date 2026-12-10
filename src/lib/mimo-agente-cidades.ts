import { CIDADES_UF_AGENTE } from "./mimo-agente-cidades-dados";

const normal = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

let mapa: Map<string, { nome: string; uf: string }> | null = null;
function cidades() {
  if (!mapa) {
    mapa = new Map();
    for (const item of CIDADES_UF_AGENTE.split(";")) {
      const [nome, uf] = item.split("|");
      mapa.set(normal(nome).replace(/[-']/g, " ").replace(/\s+/g, " "), { nome, uf });
    }
  }
  return mapa;
}

/**
 * Answer to the state question that names only a city whose name points to a single state in practice
 * ("Feira de Santana", "Diadema", "Belem", "Cidade Cotia"; real leads 05–09/12/2026). The state comes
 * from the IBGE list (see scripts/gerar-cidades-uf-agente.mjs); a city name shared by states of similar
 * size, a neighborhood or anything else stays unread, so the agent still asks for the state.
 */
export function cidadeComUfAgente(texto: string): { valor: string; evidencia: string } | null {
  const linha = texto.trim();
  if (!linha || linha.length > 60 || /[\n?\d]/.test(linha)) return null;
  const chave = normal(linha)
    .replace(/[.!,;]+$/, "")
    .replace(
      /^(?:(?:na |a )?cidade (?:de |do |da )?|(?:sou|moro) (?:de|em|no|na|do|da) |em |de )/,
      "",
    )
    .replace(/[-']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cidade = cidades().get(chave);
  return cidade ? { valor: `${cidade.nome} - ${cidade.uf}`, evidencia: linha } : null;
}
