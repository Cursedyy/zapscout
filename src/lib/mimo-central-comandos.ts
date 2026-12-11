import { z } from "zod";
import { descreverJanela, janelaSchema, LIMITE, type Janela } from "./mimo-central-disparos";

/**
 * Caixa de comandos da Central de disparos (Fase 2). A IA só traduz o pedido do administrador
 * numa lista fechada de ações; este módulo confere cada uma contra o estado atual e monta o
 * plano. Nada é executado aqui: a tela mostra o plano e só depois da confirmação chama as
 * mesmas funções de servidor dos botões (que conferem papel, empresa e estado de novo).
 * Ficam de fora, de propósito, as ações que pedem digitação na tela: aposentar chip, encerrar
 * campanha, editar o texto, criar campanha e tirar alguém da lista de SAIR.
 */

export const ACOES_COMANDO = [
  "pausar_chip",
  "retomar_chip",
  "ligar_agente_redes",
  "desligar_agente_redes",
  "incluir_aquecimento",
  "tirar_aquecimento",
  "renomear_chip",
  "janela_chip",
  "janela_chip_regra_geral",
  "iniciar_campanha",
  "pausar_campanha",
  "limite_campanha",
  "janela_campanha",
  "janela_campanha_regra_geral",
  "trocar_chip_campanha",
  "mover_fila",
  "dividir_fila",
] as const;
export type AcaoComando = (typeof ACOES_COMANDO)[number];

/** Máximo de ações num comando (um pedido grande demais volta para a tela). */
export const MAX_ACOES_COMANDO = 10;

export const comandoSchema = z.object({ texto: z.string().trim().min(3).max(500) }).strict();

/**
 * Saída estruturada pedida à IA. Sem campos opcionais nem nulos: o que não se aplica vem vazio
 * ("" , 0 ou []). Chips e campanhas são citados pelas referências curtas do contexto (C1, K2).
 */
export const SCHEMA_COMANDO = {
  type: "object",
  additionalProperties: false,
  required: ["resposta", "acoes"],
  properties: {
    resposta: { type: "string" },
    acoes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "acao",
          "chip",
          "campanha",
          "destino",
          "chips",
          "numero",
          "texto",
          "dias",
          "inicio",
          "fim",
        ],
        properties: {
          acao: { type: "string", enum: [...ACOES_COMANDO] },
          chip: { type: "string" },
          campanha: { type: "string" },
          destino: { type: "string" },
          chips: { type: "array", items: { type: "string" } },
          numero: { type: "integer" },
          texto: { type: "string" },
          dias: { type: "array", items: { type: "integer" } },
          inicio: { type: "integer" },
          fim: { type: "integer" },
        },
      },
    },
  },
} as const;

const itemSaida = z.object({
  acao: z.enum(ACOES_COMANDO),
  chip: z.string().default(""),
  campanha: z.string().default(""),
  destino: z.string().default(""),
  chips: z.array(z.string()).default([]),
  numero: z.number().int().default(0),
  texto: z.string().default(""),
  dias: z.array(z.number().int()).default([]),
  inicio: z.number().int().default(0),
  fim: z.number().int().default(0),
});
export const saidaComandoSchema = z.object({
  resposta: z.string().default(""),
  acoes: z.array(itemSaida).default([]),
});
export type SaidaComando = z.infer<typeof saidaComandoSchema>;

/** O que a IA vê e o que o plano confere: chips ativos e campanhas abertas. */
export type ContextoComando = {
  chips: {
    ref: string;
    id: string;
    nome: string;
    final: string;
    pausado: boolean;
    redesAgente: boolean;
    noAquecimento: boolean;
    janela: Janela | null;
  }[];
  campanhas: {
    ref: string;
    id: string;
    nome: string;
    vinculoId: string;
    estado: "ativa" | "pausada";
    fila: number;
    limite: number;
    janela: Janela | null;
  }[];
  /** Migração 0099 aplicada (agente e aquecimento por chip). */
  porChip: boolean;
};

/** Chamada às funções de servidor dos botões, com os dados já validados pelo plano. */
export type ChamadaComando =
  | {
      fn: "configurarChip";
      data: {
        vinculoId: string;
        pausado?: boolean;
        redesAgente?: boolean;
        aquecimento?: boolean;
        apelido?: string;
        janela?: Janela | null;
      };
    }
  | { fn: "estadoCampanha"; data: { campanhaId: string; estado: "ativa" | "pausada" } }
  | {
      fn: "editarCampanha";
      data: { campanhaId: string; limiteDiario?: number; janela?: Janela | null; confirmado: true };
    }
  | { fn: "trocarChipCampanha"; data: { campanhaId: string; vinculoId: string } }
  | { fn: "moverFila"; data: { origemId: string; destinoId: string; quantidade: number } }
  | { fn: "dividirFila"; data: { campanhaId: string; vinculos: string[]; confirmado: true } };

export type AcaoPlanejada = { descricao: string; aviso: string; chamada: ChamadaComando };
export type PlanoComando = { resposta: string; acoes: AcaoPlanejada[]; recusadas: string[] };

/** Texto do contexto para a IA (só nomes, finais e estados; nada de mensagem ou telefone). */
export function textoContextoComando(ctx: ContextoComando) {
  const chips = ctx.chips.map(
    (c) =>
      `${c.ref}: ${c.nome} (final ${c.final}) · disparos ${c.pausado ? "pausados" : "ativos"}` +
      (ctx.porChip
        ? ` · agente das redes ${c.redesAgente ? "ligado" : "desligado"} · ${c.noAquecimento ? "no" : "fora do"} aquecimento`
        : "") +
      ` · janela: ${descreverJanela(c.janela)}`,
  );
  const campanhas = ctx.campanhas.map(
    (k) =>
      `${k.ref}: "${k.nome}" · chip ${ctx.chips.find((c) => c.id === k.vinculoId)?.ref ?? "aposentado"} · ` +
      `${k.estado === "ativa" ? "enviando" : "pausada"} · fila ${k.fila} · limite ${k.limite}/dia · janela: ${descreverJanela(k.janela)}`,
  );
  return [
    "Chips de disparo ativos:",
    ...(chips.length ? chips : ["(nenhum)"]),
    "",
    "Campanhas abertas:",
    ...(campanhas.length ? campanhas : ["(nenhuma)"]),
    ...(ctx.porChip ? [] : ["", "Agente das redes e aquecimento por chip ainda indisponíveis."]),
  ].join("\n");
}

type Item = SaidaComando["acoes"][number];
const ACOES_CHIP = new Set<AcaoComando>([
  "pausar_chip",
  "retomar_chip",
  "ligar_agente_redes",
  "desligar_agente_redes",
  "incluir_aquecimento",
  "tirar_aquecimento",
  "renomear_chip",
  "janela_chip",
  "janela_chip_regra_geral",
]);

/** Confere cada ação contra o estado atual; o que não fecha vira recusa explicada, nunca palpite. */
export function planejarComando(saida: SaidaComando, ctx: ContextoComando): PlanoComando {
  const acoes: AcaoPlanejada[] = [];
  const recusadas: string[] = [];
  const chip = (ref: string) => ctx.chips.find((c) => c.ref === ref.trim().toUpperCase());
  const campanha = (ref: string) => ctx.campanhas.find((k) => k.ref === ref.trim().toUpperCase());
  const nomeK = (k: { nome: string }) => `"${k.nome}"`;
  // Estado das campanhas ao longo do plano: as ações rodam em ordem, então "pausar e trocar o
  // chip" no mesmo comando vale.
  const estado = new Map(ctx.campanhas.map((k) => [k.id, k.estado]));

  for (const a of saida.acoes.slice(0, MAX_ACOES_COMANDO)) {
    const r = planejarUma(a);
    if (typeof r === "string") recusadas.push(r);
    else acoes.push({ aviso: "", ...r });
  }
  if (saida.acoes.length > MAX_ACOES_COMANDO)
    recusadas.push(`Só ${MAX_ACOES_COMANDO} ações por comando; o resto ficou de fora.`);
  return { resposta: saida.resposta.trim().slice(0, 600), acoes, recusadas };

  function janelaDe(a: Item): Janela | string {
    const j = janelaSchema.safeParse({ dias: a.dias, inicio: a.inicio, fim: a.fim });
    return j.success
      ? j.data
      : "Janela fora da regra (dias de segunda a sexta, das 9h às 18h, início antes do fim).";
  }

  function planejarUma(a: Item): (Omit<AcaoPlanejada, "aviso"> & { aviso?: string }) | string {
    const porChip = [
      "ligar_agente_redes",
      "desligar_agente_redes",
      "incluir_aquecimento",
      "tirar_aquecimento",
    ];
    if (porChip.includes(a.acao) && !ctx.porChip)
      return "Agente e aquecimento por chip ainda não estão ativos no banco.";
    if (ACOES_CHIP.has(a.acao)) {
      const c = chip(a.chip);
      if (!c) return `Chip "${a.chip || "?"}" não encontrado entre os chips ativos.`;
      const base = { vinculoId: c.id };
      const quem = `${c.nome} (final ${c.final})`;
      switch (a.acao) {
        case "pausar_chip":
          return {
            descricao: `Pausar os disparos do ${quem}`,
            chamada: { fn: "configurarChip", data: { ...base, pausado: true } },
          };
        case "retomar_chip":
          return {
            descricao: `Retomar os disparos do ${quem}`,
            chamada: { fn: "configurarChip", data: { ...base, pausado: false } },
          };
        case "ligar_agente_redes":
          return {
            descricao: `Ligar o agente das redes no ${quem}`,
            chamada: { fn: "configurarChip", data: { ...base, redesAgente: true } },
          };
        case "desligar_agente_redes":
          return {
            descricao: `Desligar o agente das redes no ${quem}`,
            chamada: { fn: "configurarChip", data: { ...base, redesAgente: false } },
          };
        case "incluir_aquecimento":
          return {
            descricao: `Incluir o ${quem} no aquecimento`,
            chamada: { fn: "configurarChip", data: { ...base, aquecimento: true } },
          };
        case "tirar_aquecimento":
          return {
            descricao: `Tirar o ${quem} do aquecimento`,
            chamada: { fn: "configurarChip", data: { ...base, aquecimento: false } },
          };
        case "renomear_chip": {
          const apelido = a.texto.trim();
          if (apelido.length > 40) return "Apelido com até 40 letras.";
          return {
            descricao: apelido
              ? `Renomear o ${quem} para "${apelido}"`
              : `Tirar o apelido do ${quem}`,
            chamada: { fn: "configurarChip", data: { ...base, apelido } },
          };
        }
        case "janela_chip": {
          const j = janelaDe(a);
          if (typeof j === "string") return j;
          return {
            descricao: `Janela do ${quem}: ${descreverJanela(j)}`,
            chamada: { fn: "configurarChip", data: { ...base, janela: j } },
          };
        }
        case "janela_chip_regra_geral":
          return {
            descricao: `Janela do ${quem}: ${descreverJanela(null)}`,
            chamada: { fn: "configurarChip", data: { ...base, janela: null } },
          };
      }
    }
    const k = campanha(a.campanha);
    if (!k) return `Campanha "${a.campanha || "?"}" não encontrada entre as abertas.`;
    switch (a.acao) {
      case "iniciar_campanha":
        if (estado.get(k.id) === "ativa") return `${nomeK(k)} já está enviando.`;
        estado.set(k.id, "ativa");
        return {
          descricao: `Iniciar o envio de ${nomeK(k)}`,
          chamada: { fn: "estadoCampanha", data: { campanhaId: k.id, estado: "ativa" } },
        };
      case "pausar_campanha":
        if (estado.get(k.id) === "pausada") return `${nomeK(k)} já está pausada.`;
        estado.set(k.id, "pausada");
        return {
          descricao: `Pausar ${nomeK(k)}`,
          chamada: { fn: "estadoCampanha", data: { campanhaId: k.id, estado: "pausada" } },
        };
      case "limite_campanha": {
        const n = a.numero;
        if (n < LIMITE.min || n > LIMITE.max)
          return `Limite diário de ${LIMITE.min} a ${LIMITE.max} (pedido: ${n}).`;
        if (n === k.limite) return `${nomeK(k)} já está com ${n}/dia.`;
        return {
          descricao: `Mudar o limite de ${nomeK(k)} de ${k.limite} para ${n}/dia`,
          aviso:
            n > LIMITE.aviso
              ? `Acima de ${LIMITE.aviso}/dia o risco de bloqueio do chip aumenta.`
              : "",
          chamada: {
            fn: "editarCampanha",
            data: { campanhaId: k.id, limiteDiario: n, confirmado: true },
          },
        };
      }
      case "janela_campanha": {
        const j = janelaDe(a);
        if (typeof j === "string") return j;
        return {
          descricao: `Janela de ${nomeK(k)}: ${descreverJanela(j)}`,
          chamada: {
            fn: "editarCampanha",
            data: { campanhaId: k.id, janela: j, confirmado: true },
          },
        };
      }
      case "janela_campanha_regra_geral":
        return {
          descricao: `Janela de ${nomeK(k)}: ${descreverJanela(null)}`,
          chamada: {
            fn: "editarCampanha",
            data: { campanhaId: k.id, janela: null, confirmado: true },
          },
        };
      case "trocar_chip_campanha": {
        const c = chip(a.destino);
        if (!c) return `Chip "${a.destino || "?"}" não encontrado entre os chips ativos.`;
        if (c.id === k.vinculoId) return `${nomeK(k)} já usa o ${c.nome}.`;
        if (estado.get(k.id) !== "pausada")
          return `Pause ${nomeK(k)} antes de trocar o chip (pode pedir as duas coisas no mesmo comando).`;
        return {
          descricao: `Trocar o chip de ${nomeK(k)} para o ${c.nome} (final ${c.final})`,
          chamada: { fn: "trocarChipCampanha", data: { campanhaId: k.id, vinculoId: c.id } },
        };
      }
      case "mover_fila": {
        const d = campanha(a.destino);
        if (!d || d.id === k.id) return "Escolha outra campanha aberta como destino da fila.";
        if (a.numero < 1 || a.numero > k.fila)
          return `A fila de ${nomeK(k)} tem ${k.fila} contato(s) (pedido: ${a.numero}).`;
        return {
          descricao: `Mover ${a.numero} contato(s) do fim da fila de ${nomeK(k)} para ${nomeK(d)}`,
          chamada: {
            fn: "moverFila",
            data: { origemId: k.id, destinoId: d.id, quantidade: a.numero },
          },
        };
      }
      case "dividir_fila": {
        const refs = [...new Set(a.chips.map((x) => x.trim().toUpperCase()))];
        const cs = refs.map((x) => ctx.chips.find((c) => c.ref === x));
        if (cs.some((c) => !c)) return "Algum chip pedido para a divisão não foi encontrado.";
        const lista = cs as ContextoComando["chips"];
        // Sem o chip da campanha na lista, ele entra (a campanha original continua nele).
        if (!lista.some((c) => c.id === k.vinculoId)) {
          const proprio = ctx.chips.find((c) => c.id === k.vinculoId);
          if (proprio) lista.unshift(proprio);
        }
        if (lista.length < 2 || lista.length > 10) return "Divida entre 2 e 10 chips.";
        if (k.fila < lista.length) return `A fila de ${nomeK(k)} tem só ${k.fila} contato(s).`;
        return {
          descricao: `Dividir a fila de ${nomeK(k)} (${k.fila}) entre ${lista.map((c) => c.nome).join(", ")}`,
          aviso: "Cada chip novo ganha uma campanha pausada, com o mesmo texto, limite e janela.",
          chamada: {
            fn: "dividirFila",
            data: { campanhaId: k.id, vinculos: lista.map((c) => c.id), confirmado: true },
          },
        };
      }
    }
    return "Ação não reconhecida.";
  }
}
