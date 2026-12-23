import { describe, expect, it } from "vitest";
import {
  contarDias,
  contarFunil,
  contarPeriodo,
  ehVisita,
  intervaloDaLeitura,
  intervaloDoPeriodo,
  intervaloHistorico,
  linhasDoFunil,
  METAS_TAXAS_FUNIL,
  statusDaTaxa,
  notaVisita,
  observacaoVisita,
  PERIODOS,
  statusDoAtingimento,
  taxasDoFunil,
  type DadosFunil,
  type PeriodoFunil,
} from "./mimo-sales-performance";

const vazio: DadosFunil = {
  leads: [],
  contatos: [],
  assumidos: [],
  respostas: [],
  qualificacoes: [],
  visitas: [],
  propostas: [],
  confirmados: [],
};
const dia = { inicio: "2026-12-11", fim: "2026-12-11" };

describe("períodos do funil", () => {
  it("na segunda, o último dia útil cobre sexta a domingo; o resto fecha ontem", () => {
    expect(intervaloDoPeriodo("ontem", "2026-12-14")).toEqual({
      inicio: "2026-12-11",
      fim: "2026-12-13",
    });
    expect(intervaloDoPeriodo("ontem", "2026-12-15")).toEqual({
      inicio: "2026-12-14",
      fim: "2026-12-14",
    });
    expect(intervaloDoPeriodo("semana", "2026-12-14")).toEqual({
      inicio: "2026-12-07",
      fim: "2026-12-13",
    });
    expect(intervaloDoPeriodo("mes", "2026-12-14")).toEqual({
      inicio: "2026-12-01",
      fim: "2026-12-13",
    });
    expect(intervaloDoPeriodo("hoje", "2026-12-14")).toEqual({
      inicio: "2026-12-14",
      fim: "2026-12-14",
    });
  });
  it("no dia 1º mostra o mês que fechou e pula feriado no último dia útil", () => {
    expect(intervaloDoPeriodo("mes", "2027-01-01")).toEqual({
      inicio: "2026-12-01",
      fim: "2026-12-31",
    });
    expect(intervaloDoPeriodo("ontem", "2026-12-26")).toEqual({
      inicio: "2026-12-24",
      fim: "2026-12-25",
    });
  });
  it("histórico são os 60 dias anteriores", () => {
    expect(intervaloHistorico({ inicio: "2026-12-01", fim: "2026-12-13" })).toEqual({
      inicio: "2026-10-02",
      fim: "2026-11-30",
    });
    expect(contarDias({ inicio: "2026-12-11", fim: "2026-12-14" })).toEqual({
      corridos: 4,
      uteis: 2,
    });
  });
});

describe("contagem do funil", () => {
  it("usa o dia de São Paulo e conta cada lead contatado uma vez", () => {
    const c = contarFunil(
      {
        ...vazio,
        leads: [
          { id: "a", entrada_em: "2026-12-12T02:59:00Z" },
          { id: "b", entrada_em: "2026-12-12T03:00:00Z" },
        ],
        contatos: [
          { lead_id: "a", contato_em: "2026-12-11T15:00:00Z" },
          { lead_id: "a", contato_em: "2026-12-11T13:00:00Z" },
          { lead_id: "b", contato_em: "2026-12-11T13:00:00Z" },
        ],
        respostas: [
          { lead_id: "a", contato_em: "2026-12-11T14:00:00Z" },
          { lead_id: "b", contato_em: "2026-12-11T12:00:00Z" },
        ],
      },
      dia,
    );
    expect(c).toMatchObject({ leads: 1, contatos: 2, respostas: 1 });
    expect(taxasDoFunil(c).resposta).toBe(0.5);
  });
  it("soma os leads assumidos no aviso sem repetir e sem mexer na taxa de resposta", () => {
    const c = contarFunil(
      {
        ...vazio,
        contatos: [{ lead_id: "a", contato_em: "2026-12-11T13:00:00Z" }],
        respostas: [{ lead_id: "a", contato_em: "2026-12-11T14:00:00Z" }],
        assumidos: [
          { lead_id: "a", contato_em: "2026-12-11T12:00:00Z" },
          { lead_id: "b", contato_em: "2026-12-11T12:00:00Z" },
          { lead_id: "b", contato_em: "2026-12-11T18:00:00Z" },
          { lead_id: "c", contato_em: "2026-12-12T12:00:00Z" },
        ],
      },
      dia,
    );
    expect(c).toMatchObject({ contatos: 2, contatosNoPainel: 1 });
    expect(taxasDoFunil(c).resposta).toBe(1);
  });
  it("qualifica o lead uma vez, no primeiro momento", () => {
    const d = {
      ...vazio,
      qualificacoes: [
        { lead_id: "a", created_at: "2026-12-12T15:00:00Z" },
        { lead_id: "a", created_at: "2026-12-11T15:00:00Z" },
        { lead_id: "b", created_at: "2026-12-11T15:00:00Z" },
      ],
    };
    expect(contarFunil(d, dia).qualificados).toBe(2);
    expect(contarFunil(d, { inicio: "2026-12-12", fim: "2026-12-12" }).qualificados).toBe(0);
  });
  it("separa a primeira compra da recompra, mesmo com a primeira fora do período", () => {
    const p = (lead_id: string, data: string, total: number) => ({
      lead_id,
      primeira_confirmacao: `${data}T15:00:00Z`,
      total,
      entrada_em: "2026-12-01T15:00:00Z",
    });
    const c = contarFunil(
      {
        ...vazio,
        confirmados: [
          p("novo", "2026-12-11", 30000),
          p("antigo", "2026-12-11", 10000),
          p("antigo", "2026-11-20", 5000),
        ],
      },
      dia,
    );
    expect(c).toMatchObject({ convertidos: 1, recompras: 1, valorPedidos: 40000, cicloDias: 10 });
    expect(taxasDoFunil(c)).toMatchObject({ ticket: 20000, conversao: null });
  });
  it("visita conta agendada quando marcada e realizada quando concluída", () => {
    const v = (created: string, updated: string, estado: string) => ({
      created_at: `${created}T15:00:00Z`,
      updated_at: `${updated}T15:00:00Z`,
      estado,
    });
    expect(
      contarFunil(
        {
          ...vazio,
          visitas: [
            v("2026-12-11", "2026-12-11", "pendente"),
            v("2026-12-09", "2026-12-11", "concluido"),
            v("2026-12-09", "2026-12-11", "cancelado"),
          ],
        },
        dia,
      ),
    ).toMatchObject({ visitasAgendadas: 1, visitasRealizadas: 1 });
    expect(observacaoVisita("")).toBe("Visita online");
    expect(ehVisita(observacaoVisita("levar mostruário"))).toBe(true);
    expect(notaVisita(observacaoVisita("levar mostruário"))).toBe("levar mostruário");
    expect(notaVisita("Visita online")).toBe("");
  });
  it("sem a leitura das conversas, contatos fica vazio e não zero", () => {
    const c = contarFunil({ ...vazio, contatos: null }, dia);
    expect([c.contatos, c.respostas, taxasDoFunil(c).resposta]).toEqual([null, null, null]);
  });
});

it("meta multiplica pelos dias certos e o status segue a régua", () => {
  const sexta = { inicio: "2026-12-11", fim: "2026-12-13" };
  const leads = Array.from({ length: 150 }, (_, i) => ({
    id: String(i),
    entrada_em: "2026-12-11T15:00:00Z",
  }));
  const atual = contarFunil({ ...vazio, leads }, sexta);
  const historico = { ...atual, leads: 600, propostas: 22 };
  const linhas = linhasDoFunil(
    atual,
    historico,
    { tv_capturados_dia: 100, tv_visitas_dia: 2 },
    sexta,
  );
  expect(linhas.find((l) => l.chave === "leads")).toMatchObject({
    historicoDia: 10,
    metaPeriodo: 300,
    realizado: 150,
    realizadoDia: 50,
    atingimento: 0.5,
    status: "critico",
  });
  expect(linhas.find((l) => l.chave === "visitasAgendadas")).toMatchObject({
    metaPeriodo: 2,
    status: "critico",
  });
  expect(linhas.find((l) => l.chave === "convertidos")).toMatchObject({
    metaPeriodo: null,
    atingimento: null,
    status: null,
  });
  expect([1, 0.9, 0.8, 0.79, null].map(statusDoAtingimento)).toEqual([
    "ok",
    "atencao",
    "atencao",
    "critico",
    null,
  ]);
});

it("taxas de qualificação e conversão têm metas de 30% e 10%", () => {
  expect(METAS_TAXAS_FUNIL).toEqual({ qualificacao: 0.3, conversao: 0.1 });
  expect(statusDaTaxa(0.3, 0.3)).toBe("ok");
  expect(statusDaTaxa(0.25, 0.3)).toBe("atencao");
  expect(statusDaTaxa(0.05, 0.1)).toBe("critico");
  expect(statusDaTaxa(null, 0.1)).toBeNull();
});

describe("uma leitura para os quatro períodos", () => {
  // Um evento de cada tipo por dia; o lead se repete a cada 17 dias, para haver recompra e requalificação.
  const dias = Array.from({ length: 130 }, (_, i) =>
    new Date(Date.parse("2026-09-01T12:00:00Z") + i * 86_400_000).toISOString(),
  );
  const lead = (i: number) => `l${i % 17}`;
  const tudo: DadosFunil = {
    leads: dias.map((d, i) => ({ id: `n${i}`, entrada_em: d })),
    contatos: dias.map((d, i) => ({ lead_id: lead(i), contato_em: d })),
    assumidos: dias.map((d, i) => ({ lead_id: `a${i % 5}`, contato_em: d })),
    respostas: dias.map((d, i) => ({ lead_id: lead(i + 1), contato_em: d })),
    qualificacoes: dias.map((d, i) => ({ lead_id: lead(i), created_at: d })),
    visitas: dias.map((d) => ({ created_at: d, updated_at: d, estado: "concluido" })),
    propostas: dias.map((d) => ({ created_at: d })),
    confirmados: dias.map((d, i) => ({
      lead_id: `c${i % 90}`,
      primeira_confirmacao: d,
      total: 100 + i,
      entrada_em: dias[0],
    })),
  };
  const corte = ({ inicio, fim }: { inicio: string; fim: string }): DadosFunil => {
    const em = (iso: string) => iso.slice(0, 10) >= inicio && iso.slice(0, 10) <= fim;
    return {
      leads: tudo.leads.filter((l) => em(l.entrada_em)),
      contatos: tudo.contatos!.filter((l) => em(l.contato_em)),
      assumidos: tudo.assumidos.filter((l) => em(l.contato_em)),
      respostas: tudo.respostas.filter((l) => em(l.contato_em)),
      qualificacoes: tudo.qualificacoes.filter((l) => em(l.created_at)),
      visitas: tudo.visitas.filter((l) => l.updated_at.slice(0, 10) >= inicio),
      propostas: tudo.propostas,
      confirmados: tudo.confirmados.filter((l) => l.primeira_confirmacao.slice(0, 10) <= fim),
    };
  };
  it.each(["2026-12-23", "2026-12-14", "2026-12-01", "2027-01-01"])(
    "dá os mesmos números das leituras separadas em %s",
    (hoje) => {
      const periodos = (Object.keys(PERIODOS) as PeriodoFunil[]).map((p) =>
        intervaloDoPeriodo(p, hoje),
      );
      const juntos = corte(intervaloDaLeitura(periodos));
      for (const periodo of periodos) {
        const historico = intervaloHistorico(periodo);
        const separado = corte({ inicio: historico.inicio, fim: periodo.fim });
        expect(contarPeriodo(juntos, periodo)).toEqual({
          periodo,
          atual: contarFunil(separado, periodo),
          historico: contarFunil(separado, historico),
        });
      }
    },
  );
});
