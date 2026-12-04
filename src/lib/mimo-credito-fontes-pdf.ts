import { importarModulo } from "./versao-nova";
import { mascararDocumento } from "./mimo-credito";
import { ROTULO_NIVEL_RISCO, raizFormatada } from "./mimo-credito-fontes";
import { ROTULO_SISTEMA_PGFN, referenciaLegivel } from "./mimo-pgfn-dados";
import type { ResultadoPreVenda } from "./mimo-credito-fontes.functions";

const brl = (centavos: number) =>
  (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

/**
 * PDF da consulta antes da venda, gerado no navegador só com o que o servidor devolveu.
 * Vira o arquivo da análise no histórico (mesmo fluxo do anexo manual).
 */
export async function pdfConsultaPreVenda(
  r: ResultadoPreVenda,
  extra: { valor: number | null; cepEntrega: string | null },
): Promise<Blob> {
  const { jsPDF } = await importarModulo(() => import("jspdf"));
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const M = 16;
  let y = 18;
  const quebra = (h: number) => {
    if (y + h > 282) {
      doc.addPage();
      y = 18;
    }
  };
  const linha = (txt: string, tam = 9, negrito = false) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(tam);
    for (const s of doc.splitTextToSize(txt, W - 2 * M) as string[]) {
      quebra(5);
      doc.text(s, M, y);
      y += tam * 0.45 + 1;
    }
  };
  const titulo = (txt: string) => {
    y += 3;
    quebra(10);
    linha(txt, 11, true);
    doc.setDrawColor(200);
    doc.line(M, y - 2, W - M, y - 2);
    y += 1;
  };

  const consultado = new Date(r.consultadoEm).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
  linha("MiMo — Consulta de crédito antes da venda", 15, true);
  linha(`${mascararDocumento(r.documento)} · consultado em ${consultado}`, 9);
  if (extra.valor !== null || extra.cepEntrega)
    linha(
      [
        extra.valor !== null ? `Pedido pretendido: ${brl(extra.valor)}` : "",
        extra.cepEntrega ? `CEP de entrega: ${extra.cepEntrega}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );

  titulo(`Parecer automático: ${ROTULO_NIVEL_RISCO[r.parecer.nivel]}`);
  linha(r.parecer.recomendacao.titulo, 10, true);
  linha(r.parecer.recomendacao.texto);
  y += 1;
  const marca = { alto: "[ALTO]", atencao: "[ATENÇÃO]", ok: "[OK]", info: "[INFO]" } as const;
  for (const s of r.parecer.sinais) linha(`${marca[s.nivel]} ${s.fonte}: ${s.texto}`);

  if (r.receita?.estado === "ok") {
    const e = r.receita.dados;
    titulo(`Receita Federal (fonte: ${e.fonte})`);
    linha(`${e.razaoSocial}${e.nomeFantasia ? ` (${e.nomeFantasia})` : ""}`, 10, true);
    linha(`Situação: ${e.situacao} · Abertura: ${dataBr(e.abertura)} · Porte: ${e.porte || "—"}`);
    linha(
      `Capital social: ${e.capitalSocial === null ? "—" : brl(e.capitalSocial)} · Natureza: ${e.naturezaJuridica || "—"} · Simples: ${e.simples === null ? "—" : e.simples ? "sim" : "não"} · MEI: ${e.mei === null ? "—" : e.mei ? "sim" : "não"}`,
    );
    if (e.atividadePrincipal)
      linha(
        `Atividade principal: ${e.atividadePrincipal.codigo} ${e.atividadePrincipal.descricao}`,
      );
    const end = e.endereco;
    linha(
      `Endereço: ${[end.logradouro, end.numero, end.complemento, end.bairro].filter(Boolean).join(", ")} — ${end.municipio}/${end.uf} — CEP ${end.cep}`,
    );
    if (e.socios.length)
      linha(`Sócios: ${e.socios.map((s) => `${s.nome} (${s.qualificacao})`).join("; ")}`);
  }

  if (r.pgfn?.estado === "ok") {
    const { divida, raiz, referencia } = r.pgfn.dados;
    titulo("Dívida ativa da União (PGFN)");
    if (!divida) linha("Nada inscrito na dívida ativa da União.");
    else
      linha(
        `Em cobrança: ${divida.cobranca.inscricoes} (${brl(divida.cobranca.valor)}) · Parceladas, garantidas ou suspensas: ${divida.negociada.inscricoes} (${brl(divida.negociada.valor)}) · Ajuizadas: ${divida.ajuizadas} · Mais antiga: ${dataBr(divida.desde)} · Tipos: ${divida.sistemas.map((s) => ROTULO_SISTEMA_PGFN[s]).join(", ") || "—"}`,
      );
    linha(
      `Dados abertos da PGFN de ${referenciaLegivel(referencia)}, pela raiz ${raizFormatada(raiz)} (matriz e filiais).`,
      8,
    );
  }

  if (r.biro?.estado === "ok") {
    const b = r.biro.dados;
    titulo(`Birô de crédito (${b.fonte})`);
    linha(
      `Score: ${b.score ?? "não informado"}${b.faixaScore ? ` (${b.faixaScore})` : ""}${b.totalPendencias ? ` · Total de pendências: ${brl(b.totalPendencias)}` : ""}`,
    );
    if (b.motivosScore.length) linha(`Motivos do score: ${b.motivosScore.join("; ")}`);
    linha(
      `Negativações: ${b.negativacoes.length || "nada consta"} · Protestos: ${b.protestos.quantidade || "nada consta"}${b.protestos.valor ? ` (${brl(b.protestos.valor)})` : ""} · Cheques sem fundo: ${b.chequesSemFundo || "nada consta"} · Ações judiciais: ${b.acoesJudiciais} · Recuperação/falência: ${b.recuperacaoFalencia}`,
    );
    for (const n of b.negativacoes)
      linha(
        `Negativação: ${n.credor}${n.motivo ? ` — ${n.motivo}` : ""} — ${n.valor === null ? "valor não informado" : brl(n.valor)} — ${dataBr(n.data)}`,
      );
    for (const c of b.protestos.cartorios)
      linha(
        `Protesto: ${c.cartorio}${c.cidade ? ` (${c.cidade})` : ""}${c.quantidade !== null ? ` — ${c.quantidade} protesto(s)` : ""}${c.valor !== null ? ` — ${brl(c.valor)}` : ""}`,
      );
  }

  if (r.omie?.estado === "ok") {
    titulo("Omie");
    if (!r.omie.dados.encontrado) linha("Não é cliente no Omie.");
    else {
      const o = r.omie.dados.resultado;
      linha(
        `Limite: ${o.limite === null ? "sem limite cadastrado" : brl(o.limite)} · Em aberto: ${brl(o.emAberto)} · Vencido: ${brl(o.vencido)} · Maior atraso: ${o.maiorAtrasoDias} dia(s)${o.bloqueado ? " · FATURAMENTO BLOQUEADO" : ""}`,
      );
    }
  }

  if (r.painel.estado === "ok") {
    const p = r.painel.dados;
    titulo("Pedidos no painel MiMo");
    linha(
      `${p.pedidos} pedido(s): ${p.comprados} faturado(s) (${brl(p.valorComprado)}), ${p.emAndamento} em andamento, ${p.cancelados} cancelado(s).`,
    );
    for (const x of p.ultimos)
      linha(`#${x.numero} · ${dataBr(x.data)} · ${x.status} · ${brl(x.total)}`);
  }

  y += 4;
  linha(
    r.biro?.estado === "ok"
      ? "Parecer automático e informativo, com base em fontes públicas, no Omie, no painel e no birô de crédito."
      : "Parecer automático e informativo, com base em fontes públicas, no Omie e no painel. O birô de crédito não foi consultado.",
    8,
  );
  return doc.output("blob");
}
