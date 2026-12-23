import { diaLocal } from "./mimo-dashboard";
import type { CampoMeta, MetasIndicadores } from "./mimo-metas-indicadores";
import { feriadosNacionais } from "./mimo-vendas-mensais";

/**
 * Sales Performance (projeto do líder comercial, dez/2026): o funil do Tele-venda numa página só.
 * Cálculo puro. Cada evento conta no dia em que aconteceu (horário de São Paulo), não no dia em que o
 * lead entrou: a matinal olha o que a operação fez no período. Dinheiro em centavos.
 */
export const PERIODOS = {
  hoje: "Hoje",
  ontem: "Último dia útil",
  semana: "Últimos 7 dias",
  mes: "Mês até ontem",
} as const;
export type PeriodoFunil = keyof typeof PERIODOS;
export type Intervalo = { inicio: string; fim: string };

/** Visita online é um follow-up do lead com este começo na observação: concluído = realizada. */
export const PREFIXO_VISITA = "Visita online";
export const ehVisita = (observacao: string) => observacao.startsWith(PREFIXO_VISITA);
export const observacaoVisita = (nota: string) =>
  nota.trim() ? `${PREFIXO_VISITA} · ${nota.trim()}` : PREFIXO_VISITA;
export const notaVisita = (observacao: string) =>
  observacao.slice(PREFIXO_VISITA.length).replace(/^\s*·\s*/, "");

const somarDias = (data: string, n: number) =>
  new Date(Date.parse(data) + n * 86_400_000).toISOString().slice(0, 10);
export function ehDiaUtil(data: string) {
  const semana = new Date(`${data}T00:00:00Z`).getUTCDay();
  return semana !== 0 && semana !== 6 && !feriadosNacionais(Number(data.slice(0, 4))).has(data);
}

/** Fora "Hoje", tudo fecha ontem. "Último dia útil" vai até ontem: na segunda cobre sexta a domingo. */
export function intervaloDoPeriodo(periodo: PeriodoFunil, hoje: string): Intervalo {
  if (periodo === "hoje") return { inicio: hoje, fim: hoje };
  const fim = somarDias(hoje, -1);
  if (periodo === "semana") return { inicio: somarDias(hoje, -7), fim };
  if (periodo === "mes") return { inicio: `${fim.slice(0, 7)}-01`, fim };
  let inicio = fim;
  while (!ehDiaUtil(inicio)) inicio = somarDias(inicio, -1);
  return { inicio, fim };
}
export const DIAS_HISTORICO = 60;
/** Os 60 dias antes do período, base da coluna Histórico (feedback de 17/12/2026: 30 → 60). */
export const intervaloHistorico = (p: Intervalo): Intervalo => ({
  inicio: somarDias(p.inicio, -DIAS_HISTORICO),
  fim: somarDias(p.inicio, -1),
});
export function contarDias({ inicio, fim }: Intervalo) {
  let corridos = 0;
  let uteis = 0;
  for (let d = inicio; d <= fim; d = somarDias(d, 1)) {
    corridos++;
    if (ehDiaUtil(d)) uteis++;
  }
  return { corridos, uteis };
}

export type DadosFunil = {
  leads: { id: string; entrada_em: string }[];
  /** Mensagens da equipe (as do agente ficam de fora); null = não foi possível apurar. */
  contatos: { lead_id: string; contato_em: string }[] | null;
  /** Avisos do agente que a equipe marcou como atendidos: o vendedor segue pelo próprio celular, fora do painel. */
  assumidos: { lead_id: string; contato_em: string }[];
  /** Mensagens recebidas dos leads que a equipe contatou. */
  respostas: { lead_id: string; contato_em: string }[];
  /** Momentos em que um lead passou a qualificado: pela equipe na ficha ou pela pré-qualificação do agente. */
  qualificacoes: { lead_id: string; created_at: string }[];
  visitas: { created_at: string; updated_at: string; estado: string }[];
  /** Pedidos montados no Tira-pedido, sem amostra, em qualquer status. */
  propostas: { created_at: string }[];
  /** Todos os pedidos confirmados sem amostra, desde o começo (para separar a primeira compra da recompra). */
  confirmados: {
    lead_id: string;
    primeira_confirmacao: string;
    total: number;
    entrada_em: string | null;
  }[];
};

export function contarFunil(d: DadosFunil, { inicio, fim }: Intervalo) {
  const dentro = (iso: string) => {
    const dia = diaLocal(iso);
    return dia >= inicio && dia <= fim;
  };
  const unicos = (linhas: { lead_id: string }[]) => new Set(linhas.map((l) => l.lead_id)).size;

  const primeiroContato = new Map<string, number>();
  for (const c of d.contatos ?? []) {
    if (!dentro(c.contato_em)) continue;
    const t = Date.parse(c.contato_em);
    primeiroContato.set(c.lead_id, Math.min(t, primeiroContato.get(c.lead_id) ?? Infinity));
  }
  // Quem foi assumido no celular do vendedor responde lá: fica fora da taxa de resposta, que só vê o painel.
  const assumidos = d.assumidos.filter((a) => dentro(a.contato_em)).map((a) => a.lead_id);
  const responderam = d.respostas.filter((r) => {
    const contato = primeiroContato.get(r.lead_id);
    return contato !== undefined && dentro(r.contato_em) && Date.parse(r.contato_em) > contato;
  });

  // O lead qualifica uma vez: o agente pré-qualifica e a equipe pode confirmar depois.
  const qualificadoEm = new Map<string, string>();
  for (const q of d.qualificacoes) {
    const antes = qualificadoEm.get(q.lead_id);
    if (!antes || Date.parse(q.created_at) < Date.parse(antes))
      qualificadoEm.set(q.lead_id, q.created_at);
  }

  let convertidos = 0;
  let recompras = 0;
  let valorPedidos = 0;
  const ciclos: number[] = [];
  const jaComprou = new Set<string>();
  for (const p of [...d.confirmados].sort(
    (a, b) => Date.parse(a.primeira_confirmacao) - Date.parse(b.primeira_confirmacao),
  )) {
    const primeira = !jaComprou.has(p.lead_id);
    jaComprou.add(p.lead_id);
    if (!dentro(p.primeira_confirmacao)) continue;
    valorPedidos += p.total;
    if (!primeira) {
      recompras++;
      continue;
    }
    convertidos++;
    if (p.entrada_em)
      ciclos.push(
        Math.max(0, Date.parse(p.primeira_confirmacao) - Date.parse(p.entrada_em)) / 86_400_000,
      );
  }
  return {
    leads: d.leads.filter((l) => dentro(l.entrada_em)).length,
    contatos: d.contatos ? new Set([...primeiroContato.keys(), ...assumidos]).size : null,
    contatosNoPainel: d.contatos ? primeiroContato.size : null,
    respostas: d.contatos ? unicos(responderam) : null,
    qualificados: [...qualificadoEm.values()].filter(dentro).length,
    visitasAgendadas: d.visitas.filter((v) => dentro(v.created_at)).length,
    visitasRealizadas: d.visitas.filter((v) => v.estado === "concluido" && dentro(v.updated_at))
      .length,
    propostas: d.propostas.filter((p) => dentro(p.created_at)).length,
    convertidos,
    recompras,
    valorPedidos,
    cicloDias: ciclos.length ? ciclos.reduce((s, c) => s + c, 0) / ciclos.length : null,
  };
}
export type ContagemFunil = ReturnType<typeof contarFunil>;

/** Do início do histórico mais antigo ao fim do período mais recente: o que ler para contar todos de uma vez. */
export function intervaloDaLeitura(periodos: Intervalo[]): Intervalo {
  return {
    inicio: periodos.map((p) => intervaloHistorico(p).inicio).sort()[0],
    fim: periodos.map((p) => p.fim).sort()[periodos.length - 1],
  };
}

/** Período e histórico a partir de uma leitura que pode cobrir mais dias que os dele. */
export function contarPeriodo(dados: DadosFunil, periodo: Intervalo) {
  const historico = intervaloHistorico(periodo);
  // O lead qualifica uma vez dentro da janela do período: dias a mais na leitura não podem mudar a conta.
  const janela = {
    ...dados,
    qualificacoes: dados.qualificacoes.filter(({ created_at }) => {
      const dia = diaLocal(created_at);
      return dia >= historico.inicio && dia <= periodo.fim;
    }),
  };
  return {
    periodo,
    atual: contarFunil(janela, periodo),
    historico: contarFunil(janela, historico),
  };
}

type ChaveIndicador =
  | "leads"
  | "contatos"
  | "qualificados"
  | "visitasAgendadas"
  | "visitasRealizadas"
  | "propostas"
  | "convertidos"
  | "recompras";
/** Uma linha por indicador, na ordem do funil. `uteis`: a meta e o histórico valem só para dias úteis. */
export const INDICADORES_FUNIL: {
  chave: ChaveIndicador;
  etapa: string;
  rotulo: string;
  meta?: string;
  uteis: boolean;
}[] = [
  {
    chave: "leads",
    etapa: "Prospecção",
    rotulo: "Leads recebidos",
    meta: "tv_capturados_dia",
    uteis: false,
  },
  {
    chave: "contatos",
    etapa: "Prospecção",
    rotulo: "Contatos da equipe",
    meta: "tv_contatos_dia",
    uteis: true,
  },
  {
    chave: "qualificados",
    etapa: "Qualificação",
    rotulo: "Leads qualificados",
    meta: "tv_qualificados_dia",
    uteis: false,
  },
  {
    chave: "visitasAgendadas",
    etapa: "Qualificação",
    rotulo: "Visitas online agendadas",
    meta: "tv_visitas_dia",
    uteis: true,
  },
  {
    chave: "visitasRealizadas",
    etapa: "Qualificação",
    rotulo: "Visitas online realizadas",
    uteis: true,
  },
  {
    chave: "propostas",
    etapa: "Proposta",
    rotulo: "Propostas montadas",
    meta: "tv_propostas_dia",
    uteis: true,
  },
  {
    chave: "convertidos",
    etapa: "Fechamento",
    rotulo: "Leads convertidos",
    meta: "tv_convertidos_dia",
    uteis: false,
  },
  {
    chave: "recompras",
    etapa: "Expansão",
    rotulo: "Recompras",
    meta: "tv_recompras_dia",
    uteis: true,
  },
];
/**
 * Metas das taxas do funil, em % inteiro. Sem meta lançada no botão Metas valem as do líder
 * (feedback de 17/12/2026): qualificação 30% (qualificados ÷ leads) e conversão 10% (convertidos ÷ leads).
 */
export const METAS_TAXAS_FUNIL = { qualificacao: 0.3, conversao: 0.1 } as const;
export const CAMPOS_METAS_FUNIL: CampoMeta[] = INDICADORES_FUNIL.filter((i) => i.meta).map((i) => ({
  chave: i.meta!,
  rotulo: `${i.rotulo} por dia`,
  tipo: "inteiro",
  ajuda: i.uteis ? "Só dias úteis." : "Todos os dias do mês.",
}));

export type StatusFunil = "ok" | "atencao" | "critico" | null;
/** Régua do projeto: 100% cumprido; de 80% a 99%, atenção; abaixo disso, crítico. */
export const statusDoAtingimento = (a: number | null): StatusFunil =>
  a === null ? null : a >= 1 ? "ok" : a >= 0.8 ? "atencao" : "critico";

/** Taxa do funil contra a meta da taxa, na mesma régua dos indicadores. */
export const statusDaTaxa = (taxa: number | null, meta: number): StatusFunil =>
  taxa === null || !meta ? null : statusDoAtingimento(taxa / meta);

export function linhasDoFunil(
  atual: ContagemFunil,
  historico: ContagemFunil,
  metas: MetasIndicadores,
  periodo: Intervalo,
) {
  const dias = contarDias(periodo);
  const antes = contarDias(intervaloHistorico(periodo));
  return INDICADORES_FUNIL.map((i) => {
    const realizado = atual[i.chave];
    const base = historico[i.chave];
    const diasAntes = i.uteis ? antes.uteis : antes.corridos;
    const porDia = i.meta ? metas[i.meta] : undefined;
    const diasPeriodo = i.uteis ? dias.uteis : dias.corridos;
    const metaPeriodo = porDia === undefined ? null : porDia * diasPeriodo;
    const atingimento = metaPeriodo && realizado !== null ? realizado / metaPeriodo : null;
    return {
      ...i,
      historicoDia: base === null || !diasAntes ? null : base / diasAntes,
      metaPeriodo,
      realizado,
      /** Só quando o período soma mais de um dia: é o que se compara com o histórico. */
      realizadoDia: realizado === null || diasPeriodo < 2 ? null : realizado / diasPeriodo,
      atingimento,
      status: statusDoAtingimento(atingimento),
    };
  });
}
export type LinhaFunil = ReturnType<typeof linhasDoFunil>[number];

const taxa = (n: number | null, d: number | null) => (n !== null && d ? n / d : null);
export const taxasDoFunil = (c: ContagemFunil) => ({
  resposta: taxa(c.respostas, c.contatosNoPainel),
  qualificacao: taxa(c.qualificados, c.leads),
  fechamento: taxa(c.convertidos, c.qualificados),
  conversao: taxa(c.convertidos, c.leads),
  ticket: taxa(c.valorPedidos, c.convertidos + c.recompras),
});
