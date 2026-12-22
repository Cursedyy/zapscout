import { z } from "zod";

const regraSchema = z.object({
  minimoCentavos: z.number().int().min(1).max(100_000_000),
  frete: z.enum(["CIF", "FOB"]),
});
export const politicaComercialAgenteSchema = z
  .object({
    revisada: z.boolean().default(false),
    regioes: z
      .array(
        regraSchema.extend({
          ufs: z
            .array(z.string().regex(/^[A-Z]{2}$/))
            .min(1)
            .max(27),
        }),
      )
      .max(27),
    demais: regraSchema,
    pix: z.boolean(),
    // Opcional (configs antigos seguem válidos): desconto aprovado do Pix, em % inteiro. Só este valor é informado.
    pixDescontoPct: z.number().int().min(0).max(20).optional(),
    cartao: z
      .object({
        maxParcelas: z.number().int().min(1).max(12),
        juros: z.enum(["com_juros", "sem_juros", "consultar"]),
        // Opcional: parcelas sem juros (1x até N); acima disso vale "juros". Ignorado quando juros é "sem_juros".
        semJurosAte: z.number().int().min(1).max(12).optional(),
      })
      .nullable(),
    boleto: z.enum(["analise_credito", "consultar"]).nullable(),
    bonificacaoFrete: z.boolean(),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    for (const [i, r] of p.regioes.entries())
      for (const uf of r.ufs) {
        if (!(uf in estados) || seen.has(uf))
          ctx.addIssue({
            code: "custom",
            path: ["regioes", i, "ufs"],
            message: "Confira as UFs; cada estado deve aparecer em uma única região.",
          });
        seen.add(uf);
      }
  });
export type PoliticaComercialAgente = z.infer<typeof politicaComercialAgenteSchema>;
const estados: Record<string, string> = {
  AC: "acre",
  AL: "alagoas",
  AP: "amapa",
  AM: "amazonas",
  BA: "bahia",
  CE: "ceara",
  DF: "distrito federal",
  ES: "espirito santo",
  GO: "goias",
  MA: "maranhao",
  MT: "mato grosso",
  MS: "mato grosso do sul",
  MG: "minas gerais",
  PA: "para",
  PB: "paraiba",
  PR: "parana",
  PE: "pernambuco",
  PI: "piaui",
  RJ: "rio de janeiro",
  RN: "rio grande do norte",
  RS: "rio grande do sul",
  RO: "rondonia",
  RR: "roraima",
  SC: "santa catarina",
  SP: "sao paulo",
  SE: "sergipe",
  TO: "tocantins",
};
const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const PERGUNTA_ESTADO_POLITICA =
  "Em qual estado você vai receber? Assim te passo o mínimo e o frete.";
/** Closes the per-region summary sent when the state is still unknown. */
export const PERGUNTA_ESTADO_RESUMO_POLITICA = "Em qual estado você vai receber?";
/** The policy's own state question (alone or after the per-region summary). */
export function perguntaEstadoPoliticaAgente(texto?: string) {
  const t = texto?.trim() ?? "";
  return t === PERGUNTA_ESTADO_POLITICA || t.endsWith(` ${PERGUNTA_ESTADO_RESUMO_POLITICA}`);
}
const reais = (centavos: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(centavos / 100);
const textoFrete = (frete: "CIF" | "FOB") => (frete === "CIF" ? "frete incluído (CIF)" : "frete por sua conta (FOB)");
/**
 * State unknown: every approved rule in one sentence, then the state question (simulator 09/12/2026:
 * "qual o pedido mínimo" got only a state question). Null when it would not fit.
 */
function resumoRegioesPoliticaAgente(p: PoliticaComercialAgente, tamanho: number) {
  const partes = p.regioes.map((r) => `${reais(r.minimoCentavos)} em ${r.ufs.join(", ")}, com ${textoFrete(r.frete)}`);
  partes.push(`${reais(p.demais.minimoCentavos)} nos demais estados, com ${textoFrete(p.demais.frete)}`);
  const lista = partes.length === 2 ? partes.join(", e ") : partes.join("; ");
  const texto = `O pedido mínimo é ${lista}. ${PERGUNTA_ESTADO_RESUMO_POLITICA}`;
  return texto.length <= tamanho ? texto : null;
}
type Mensagem = { role: "user" | "assistant"; content: string };
export function politicaRevisadaAgente(c: {
  conhecimentoRevisado: boolean;
  politicaComercial: PoliticaComercialAgente | null;
}) {
  return !!(c.conhecimentoRevisado && c.politicaComercial?.revisada);
}
/**
 * "Dá prazo?", "vende a prazo?", "pega o dinheiro na hora?": a question about paying later, answered
 * with the approved payment terms. Delivery time ("prazo de entrega", "prazo pra chegar") is not payment.
 * Receives already normalized text.
 */
export function prazoPagamentoAgente(t: string) {
  if (/\bprazo\b.{0,20}\b(?:entrega|envio|chegar|chega|receber|postagem|despacho)\b/.test(t)) return false;
  return (
    /\b(?:a prazo|prazo (?:de|para|pra) (?:pagar|pagamento|pagto))\b/.test(t) ||
    /\b(?:da|dao|tem|faz|fazem|aceita|aceitam|trabalha|trabalham|vende|vendem|parcela|parcelam)\b(?: (?:com|um|o|a))? prazo\b/.test(t) ||
    /\b(?:dinheiro|pagamento|pagar)\b.{0,15}\bna hora\b/.test(t)
  );
}

export function temasPoliticaAgente(texto: string) {
  const t = normal(texto);
  const geral = /\b(condicoes comerciais|condicoes de compra|condicoes de revenda)\b/.test(t);
  return {
    // "Valor do investimento" / "quanto preciso investir" is the minimum order (default reading,
    // same equivalence as the hot-lead notice; pending the owner's confirmation).
    minimo: geral || /\b(minimo|minima|primeiro pedido|pedido inicial|investimento|valor inicial)\b/.test(t) ||
      /\bquanto\b.{0,30}\binvestir\b|\binvestir\b.{0,15}\bquanto\b/.test(t),
    frete: geral || /\b(frete|cif|fob|bonificacoes|bonificacao)\b/.test(t),
    pagamento:
      geral ||
      prazoPagamentoAgente(t) ||
      /\b(pagamento|pagamentos|pagar|pix|cartao|cartoes|boleto|boletos|parcelamento|parcelar|parcela|parcelas|parcelo|parcelado|parcelada|juros|taxa|taxas|vezes)\b|\b\d{1,2}\s?x\b/.test(
        t,
      ),
    bonificacao:
      /\b(frete).{0,35}(gratis|gratuito|desconto|abater)|\b(gratis|gratuito|desconto).{0,35}(frete)|\bbonifica(?:cao|coes)\b/.test(
        t,
      ),
  };
}
export function consultaPoliticaAgente(texto: string) {
  const p = temasPoliticaAgente(texto);
  return p.minimo || p.frete || p.pagamento;
}
/** "Tem desconto no Pix?": dúvida sobre a condição publicada, não pedido de desconto extra. */
export function perguntaDescontoPixAgente(texto: string) {
  const t = normal(texto);
  return (
    /\bdesconto\b.{0,30}\bpix\b|\bpix\b.{0,30}\bdesconto\b/.test(t) &&
    !/\b(mais|maior|extra|adicional|outro|outra|alem)\b.{0,20}\bdesconto\b|\bdesconto\b.{0,20}\b(maior|extra|adicional|a mais|alem)\b/.test(
      t,
    )
  );
}
/** A pergunta sobre o desconto do Pix só deixa de ser negociação se a política revisada aprovou esse desconto. */
export function negociacaoAgente(texto: string, politica?: PoliticaComercialAgente | null) {
  const t = normal(texto),
    temas = temasPoliticaAgente(texto);
  const descontoPixAprovado = !!(
    politica?.pix &&
    politica.pixDescontoPct &&
    perguntaDescontoPixAgente(texto)
  );
  return (
    /\b(negociar|negociacao|baixar|reduzir|excecao|melhorar|fechar pedido|fechar negocio)\b/.test(
      t,
    ) ||
    (/\bdesconto\b/.test(t) && !temas.bonificacao && !descontoPixAprovado) ||
    /\b(pedido|comprar).{0,30}\b(menor|menos|abaixo)\b|\b(menor|menos|abaixo).{0,30}\b(minimo|pedido)\b/.test(
      t,
    ) ||
    /\b(mudar|trocar|alterar).{0,30}\b(endereco|estado|entrega)\b/.test(t)
  );
}
// "Sul de Minas", "Triângulo de Minas": a region phrase that names Minas Gerais anywhere.
const regiaoMinasAgente =
  /\b(?:sul|norte|interior|oeste|leste|noroeste|nordeste|sudoeste|sudeste|centro(?:-oeste)?|triangulo|regiao) (?:de|do|das) minas\b/;
// Lowercase two-letter words that are also UFs ("se", "tô", "cê", "pá", "má") never count as a state.
const siglasAmbiguasAgente = new Set(["se", "to", "ce", "pa", "ma"]);
const negacaoEstadoAgente = /\b(nao sou|nao moro|nao e|nao fica|talvez|se eu)\b/;
/** UFs named in one text. respostaLocal (an answer to the state/location question, or the stored location
 * field) also reads a bare "Minas" and lowercase UFs as words ("sp e mg"); elsewhere they stay ambiguous. */
function ufsNoTextoAgente(texto: string, respostaLocal: boolean) {
  const t = normal(texto);
  return Object.entries(estados)
    .filter(([uf, nome]) => {
      // "para" alone is a preposition; accept the state name with its accent or an explicit location prefix.
      const porNome =
        uf === "PA"
          ? /pará/i.test(texto) || /\b(?:estado do|sou do|moro no) para\b/.test(t)
          : new RegExp(`\\b${nome}\\b${uf === "MT" ? "(?! do sul)" : ""}`).test(t);
      const porSigla =
        new RegExp(`\\b${uf}\\b`).test(texto) ||
        t.trim() === uf.toLowerCase() ||
        new RegExp(
          `(?:estado (?:de|do)|sou (?:de|do)|moro (?:em|no)|entrega (?:em|no)|[-/,])\\s*${uf.toLowerCase()}\\b`,
        ).test(t) ||
        (respostaLocal && !siglasAmbiguasAgente.has(uf.toLowerCase()) &&
          new RegExp(`(?<![\\p{L}\\p{M}])${uf.toLowerCase()}(?![\\p{L}\\p{M}])`, "u").test(t));
      const minas = uf === "MG" && (regiaoMinasAgente.test(t) || (respostaLocal && /\bminas\b/.test(t)));
      return porSigla || porNome || minas;
    })
    .map(([uf]) => uf);
}
// A state is taken only from explicit text/evidence; city, area code and partner name never imply it.
export function estadoExplicitoAgente(mensagens: Mensagem[]) {
  const textos = mensagens.filter((m) => m.role === "user").map((m) => m.content);
  for (const texto of [...textos].reverse()) {
    const t = normal(texto);
    const encontrados = ufsNoTextoAgente(texto, false);
    if (!encontrados.length) continue;
    if (encontrados.length !== 1 || negacaoEstadoAgente.test(t))
      return null;
    return encontrados[0];
  }
  return null;
}
/** Every state explicitly named in one text: a distributor may serve several ("Interior de SP e sul de
 * Minas"). Negation, doubt or a choice between states ("SP ou MG") yields none. Single-state readers
 * (policy, freight) keep estadoExplicitoAgente. */
export function estadosExplicitosAgente(texto: string, respostaLocal = false) {
  const t = normal(texto);
  const ufs = ufsNoTextoAgente(texto, respostaLocal);
  if (negacaoEstadoAgente.test(t) || (ufs.length > 1 && /\bou\b/.test(t))) return [];
  return ufs;
}

// Words a region answer may carry besides the states ("interior de", "uma micro região do sul de").
const palavrasRegiaoAgente = new Set([
  "de", "do", "da", "dos", "das", "e", "a", "o", "as", "os", "um", "uma", "no", "na", "nos", "nas", "em",
  "pelo", "pela", "todo", "toda", "inteiro", "inteira", "parte", "algumas", "alguns", "cidades", "estado",
  "regiao", "regioes", "microrregiao", "micro", "macro", "macrorregiao", "interior", "capital", "litoral",
  "grande", "sul", "norte", "leste", "oeste", "centro", "centro-oeste", "nordeste", "sudeste", "noroeste",
  "sudoeste", "baixada", "serra", "vale", "zona", "mata", "metropolitana", "pequena", "tambem", "mais",
  "triangulo", "mineiro", "paulista", "fluminense",
]);
const escaparRegexAgente = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "Interior de São Paulo e uma micro região do sul de minas", "SP e MG", "Grande SP": an answer made only of
 * explicit states and region words, kept as the lead wrote it. Two states need "e", a comma or a slash between
 * them ("Santa Catarina Paraná" stays unread). */
function regiaoDeclaradaAgente(texto: string, respostaLocal: boolean) {
  const linha = texto.trim().replace(/[.!]+$/, "").trim();
  const t = normal(linha);
  if (!linha || linha.length > 120 || /[\n?]/.test(linha) ||
    /\b(?:nao|nem|talvez|menos|exceto|corrigindo|quis dizer|quer dizer|ou|se)\b/.test(t)) return null;
  const ufs = estadosExplicitosAgente(linha, respostaLocal);
  if (!ufs.length) return null;
  const termos = ufs.flatMap((uf) => [estados[uf], uf.toLowerCase(), ...(uf === "MG" ? ["minas"] : [])])
    .sort((x, y) => y.length - x.length).map(escaparRegexAgente);
  const tokens = t.replace(new RegExp(`(?<![\\p{L}\\p{M}])(?:${termos.join("|")})(?![\\p{L}\\p{M}])`, "gu"), " # ")
    .replace(/\s[-–]\s|[,;/&+]/g, " , ").split(/\s+/).filter(Boolean);
  if (!tokens.every((p) => p === "#" || p === "," || palavrasRegiaoAgente.has(p))) return null;
  const marcas = tokens.flatMap((p, i) => (p === "#" ? [i] : []));
  if (marcas.some((i, k) => k > 0 && !tokens.slice(marcas[k - 1] + 1, i).some((p) => p === "e" || p === ",")))
    return null;
  return { valor: linha, evidencia: linha };
}

// "Eu moro em coribe Ba" (real case 21/12/2026) is a city with its state, like "moro em Coribe BA".
const prefixoLocalAgente = /^(?:(?:no |o )?estado (?:de|do|da)|(?:eu )?(?:sou|moro) (?:de|em|no|na|do|da))\s+/iu;
function ufDoTermoAgente(termo: string) {
  const t = normal(termo);
  return Object.entries(estados).find(([uf, nome]) =>
    t === uf.toLowerCase() || (t === nome && (uf !== "PA" || /pará/i.test(termo))))?.[0];
}
/** One-line answer with the explicit state next to a city: "SP Indaiatuba", "Indaiatuba/SP",
 * "Campo Grande - Mato Grosso do Sul". The city never supplies the state; it is only kept. */
function estadoComCidadeAgente(linha: string) {
  const partes = linha.replace(prefixoLocalAgente, "").trim().split(/\s*[-–/,]\s*|\s+/).filter(Boolean);
  if (partes.length < 2 || partes.length > 8) return null;
  const achados: { uf: string; cidade: string }[] = [];
  for (const lado of ["inicio", "fim"] as const) {
    for (let k = Math.min(4, partes.length - 1); k >= 1; k--) {
      const estado = lado === "inicio" ? partes.slice(0, k) : partes.slice(-k);
      const uf = ufDoTermoAgente(estado.join(" "));
      // "Tô pensando", "se for possível", "cê pode": words opening a sentence, not Tocantins, Sergipe or Ceará.
      if (!uf || (lado === "inicio" && /^(?:[Tt][oô]|[Ss]e|pa|ma|ce|[Cc]ê)$/.test(estado.join(" ")))) continue;
      const cidade = (lado === "inicio" ? partes.slice(k) : partes.slice(0, -k)).join(" ");
      // A sentence ending in a UF ("quero revender em SP") is not a city.
      if (/^[\p{L}\p{M}'’ ]{2,50}$/u.test(cidade) && cidade.split(" ").length <= 5 &&
        !/\b(?:quero|gostaria|pretendo|revend\w*|vend\w*|sou|moro|tenho|para|pra|eu|minha|meu|aqui|cidade|estado|em|no|na|ou|e)\b/.test(normal(cidade)) &&
        !estadoExplicitoAgente([{ role: "user", content: cidade }]))
        achados.push({ uf, cidade });
      break;
    }
  }
  if (!achados.length || new Set(achados.map(a => a.uf)).size !== 1) return null;
  // Keep the literal answer ("SP Indaiatuba"): it is its own evidence and still holds the explicit UF.
  return { valor: linha.replace(prefixoLocalAgente, "").trim(), evidencia: linha };
}

/** A short answer to the state question. respostaLocal marks the answer to that question, where a bare
 * "Minas" or lowercase UFs also count; one or more explicit states with region words are accepted as written. */
export function estadoDeclaradoNaRespostaAgente(texto: string, respostaLocal = false) {
  return estadoUnicoNaRespostaAgente(texto) ?? regiaoDeclaradaAgente(texto, respostaLocal);
}
function estadoUnicoNaRespostaAgente(texto: string) {
  const linhas = texto.trim().split(/\n/).map(linha => linha.trim()).filter(Boolean);
  if (linhas.length > 2 || !linhas.every(linha => /^[\p{L}\p{M} -]{2,70}$/u.test(linha) ||
      (linhas.length === 1 && /^[\p{L}\p{M} –/,-]{4,70}$/u.test(linha))) ||
    /\b(?:nao|talvez|menos|exceto|corrigindo|quis dizer|ou)\b/.test(normal(texto))) return null;
  if (linhas.length === 1 && !ufDoTermoAgente(linhas[0].replace(prefixoLocalAgente, "")))
    return estadoComCidadeAgente(linhas[0]);
  const declaracoes = linhas.flatMap(linha => {
    const valor = linha.replace(prefixoLocalAgente, "");
    const uf = estadoExplicitoAgente([{ role: "user", content: valor }]);
    return uf && (normal(valor) === uf.toLowerCase() || normal(valor) === estados[uf])
      ? [{ valor, evidencia: linha, uf }] : [];
  });
  if (!declaracoes.length || new Set(declaracoes.map(d => d.uf)).size !== 1) return null;
  const { valor, evidencia, uf } = declaracoes[0];
  // An additional city can accompany the explicit state but never supplies a missing UF.
  if (linhas.some(linha => {
    const outro = estadoExplicitoAgente([{ role: "user", content: linha }]);
    return outro && outro !== uf;
  })) return null;
  return { valor, evidencia };
}
/** Frase do Pix: o desconto vem só do config aprovado; sem ele, a frase antiga. */
export function textoPixAgente(p: Pick<PoliticaComercialAgente, "pixDescontoPct">) {
  return p.pixDescontoPct
    ? `Você pode pagar por Pix com ${p.pixDescontoPct}% de desconto.`
    : "Você pode pagar por Pix.";
}
/** Frase do cartão: sem semJurosAte (configs antigos) mantém o texto antigo. */
export function textoCartaoAgente(c: NonNullable<PoliticaComercialAgente["cartao"]>) {
  const n = c.maxParcelas,
    s = c.semJurosAte;
  if (s && c.juros !== "sem_juros") {
    if (s >= n) return `No cartão, dá para parcelar em até ${n} vezes, sem juros.`;
    const faixa = s + 1 === n ? `em ${n}x` : `de ${s + 1}x a ${n}x`;
    const acima =
      c.juros === "com_juros"
        ? "com juros, e a equipe confirma as taxas com você"
        : "com as condições confirmadas pela equipe";
    return `No cartão, dá para parcelar em até ${s}x sem juros; ${faixa}, ${acima}.`;
  }
  return `No cartão, dá para parcelar em até ${n} vezes, ${c.juros === "com_juros" ? "com juros; a equipe confirma as taxas com você" : c.juros === "sem_juros" ? "sem juros" : "com as condições confirmadas pela equipe"}.`;
}
export function respostaPoliticaAgente(
  c: {
    conhecimentoRevisado: boolean;
    politicaComercial: PoliticaComercialAgente | null;
    tamanho: number;
  },
  mensagens: Mensagem[],
) {
  if (!politicaRevisadaAgente(c)) return null;
  const p = c.politicaComercial!;
  let ultimoAssistant = -1;
  for (let i = mensagens.length - 1; i >= 0; i--)
    if (mensagens[i].role === "assistant") {
      ultimoAssistant = i;
      break;
    }
  const texto = mensagens
    .slice(ultimoAssistant + 1)
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join("\n");
  if (negociacaoAgente(texto, p) || /\bboletos?\b/.test(normal(texto))) return null;
  const temas = temasPoliticaAgente(texto);
  const uf = estadoExplicitoAgente(mensagens);
  if (perguntaEstadoPoliticaAgente(mensagens[ultimoAssistant]?.content) && uf) {
    temas.minimo = true;
    temas.frete = true;
  }
  if (!temas.minimo && !temas.frete && !temas.pagamento) return null;
  // Unit prices and custom quotes are never supplied by the policy responder.
  if (
    /\b(preco|precos|quanto custa|cotacao|orcamento|valor unitario|tabela de precos|margem|lucro|rentabilidade)\b/.test(
      normal(texto),
    )
  )
    return null;
  const blocos: string[] = [];
  if (temas.minimo || temas.frete) {
    if (p.regioes.length && !uf)
      blocos.push(resumoRegioesPoliticaAgente(p, c.tamanho) ?? PERGUNTA_ESTADO_POLITICA);
    else {
      const regra = p.regioes.find((r) => uf && r.ufs.includes(uf)) ?? p.demais;
      const valor = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
        regra.minimoCentavos / 100,
      );
      blocos.push(
        `${uf ? `Para ${uf}, o` : "O"} pedido mínimo é ${valor}. ${regra.frete === "CIF" ? "O frete já está incluído (CIF)." : "O frete fica por sua conta (FOB)."}`,
      );
      if (temas.bonificacao && regra.frete === "FOB" && p.bonificacaoFrete)
        blocos.push(
          "Podemos ajudar com uma bonificação no frete. A equipe confirma o valor com você, sem garantia de cobrir todo o custo.",
        );
    }
  }
  if (temas.pagamento) {
    const t = normal(texto),
      geral =
        prazoPagamentoAgente(t) ||
        /\b(pagamento|pagamentos|pagar|condicoes comerciais|condicoes de compra|condicoes de revenda)\b/.test(
          t,
        );
    if (
      (/\bpix\b/.test(t) && !p.pix) ||
      (/\b(cartao|cartoes)\b/.test(t) && !p.cartao)
    )
      return null;
    if ((geral || /\bpix\b/.test(t)) && p.pix) blocos.push(textoPixAgente(p));
    if (
      (geral ||
        /\b(cartao|cartoes|parcelamento|parcelar|parcela|parcelas|parcelo|parcelado|parcelada|juros|vezes)\b|\b\d{1,2}\s?x\b/.test(
          t,
        )) &&
      p.cartao
    )
      blocos.push(textoCartaoAgente(p.cartao));
    if (/\b(taxa|taxas|valor da parcela|simulacao|simular)\b/.test(t)) return null;
    if (!blocos.length) return null;
  }
  // Keep conditions whole; truncating a sentence could hide credit or interest restrictions.
  const selecionados: string[] = [];
  for (const bloco of blocos)
    if ([...selecionados, bloco].join(" ").length <= c.tamanho) selecionados.push(bloco);
  return selecionados.length ? selecionados.join(" ") : null;
}
