import { mascararDocumento } from "./mimo-credito";
import { ROTULO_NIVEL_RISCO } from "./mimo-credito-fontes";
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
  const { jsPDF } = await import("jspdf");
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

  if (r.sancoes.estado === "ok") {
    titulo("Sanções federais (CEIS/CNEP)");
    if (!r.sancoes.dados.length) linha("Nenhum registro.");
    for (const s of r.sancoes.dados)
      linha(`${s.cadastro}: ${s.tipo} — ${s.orgao} — de ${dataBr(s.inicio)} a ${dataBr(s.fim)}`);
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
    "Parecer automático e informativo, com base em fontes públicas, no Omie e no painel. Não inclui score, protestos nem negativações de birô.",
    8,
  );
  return doc.output("blob");
}
