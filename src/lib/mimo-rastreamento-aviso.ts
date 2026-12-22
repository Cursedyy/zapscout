import { normalizarTelefoneMimo } from "./mimo-leads";
import { telefoneExibidoTira } from "./mimo-tira-clientes";
import { hashTokenMimo } from "./mimo-whatsapp";

/**
 * Aviso ao cliente de pedido faturado ou enviado. Módulo puro (tela e servidor): o texto é
 * montado igual nos dois lados e o servidor sempre refaz o texto antes de enviar.
 */
export const STATUS_AVISO = ["faturado", "enviado"] as const;
export type StatusAviso = (typeof STATUS_AVISO)[number];

/** Prazo de saída prometido ao cliente depois do faturamento. */
export const PRAZO_SAIDA_AVISO = "até 3 dias úteis";
/** Chaves por pedido e status: um envio que falhou pode ser refeito, mas nunca mais de 3 vezes. */
export const TENTATIVAS_AVISO = 3;
const MAX_CODIGOS = 10;
const RESERVA_MS = 3 * 60_000;

export type DadosAviso = {
  status: StatusAviso;
  numero: number;
  cliente: string;
  nf?: string | null;
  transportadora?: string | null;
  prazo?: string | null;
  codigos?: string[];
  /** Número da linha que envia (telefone do atendimento). */
  atendimento?: string | null;
};

export function linkRastreio(codigo: string) {
  // shortcut: só os Correios têm link público pelo código; outras transportadoras vão sem link.
  return /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigo)
    ? `https://rastreamento.correios.com.br/app/index.php?objetos=${codigo}`
    : null;
}

export function textoAvisoCliente(d: DadosAviso) {
  // Lead sem nome guarda o telefone no lugar: sem letra, vale a saudação sem nome.
  const nome = /\p{L}/u.test(d.cliente) ? d.cliente.trim() : "";
  const linhas = [nome ? `Olá, ${nome}! Aqui é da MiMo.` : "Olá! Aqui é da MiMo."];
  const nf = d.nf?.trim();
  if (d.status === "faturado") {
    linhas.push(
      `Seu pedido nº ${d.numero} foi faturado${nf ? ` (NF ${nf})` : ""}.`,
      `Ele sai para entrega em ${PRAZO_SAIDA_AVISO}. Assim que for despachado, mandamos aqui o código de rastreio.`,
    );
    return linhas.join("\n");
  }
  const transportadora = d.transportadora?.trim();
  linhas.push(
    `Seu pedido nº ${d.numero} foi enviado${transportadora ? ` pela transportadora ${transportadora}` : ""}.`,
  );
  const todos = d.codigos ?? [];
  const codigos = todos.slice(0, MAX_CODIGOS);
  if (codigos.length === 1) {
    const link = linkRastreio(codigos[0]);
    linhas.push(`Código de rastreio: ${codigos[0]}`);
    if (link) linhas.push(`Acompanhe: ${link}`);
  } else if (codigos.length) {
    linhas.push("Códigos de rastreio:");
    for (const c of codigos) {
      const link = linkRastreio(c);
      linhas.push(link ? `${c}: ${link}` : c);
    }
    if (todos.length > codigos.length)
      linhas.push(`E mais ${todos.length - codigos.length} código(s): peça a lista completa por aqui.`);
  }
  const prazo = d.prazo?.trim();
  if (prazo && !/confirmar/i.test(prazo))
    linhas.push(
      `Previsão de entrega: ${prazo.charAt(0).toLocaleLowerCase("pt-BR")}${prazo.slice(1)} após o envio.`,
    );
  if (codigos.length) linhas.push("Qualquer dúvida, é só responder esta mensagem.");
  else
    linhas.push(
      `O código de rastreio ainda não está disponível. Para acompanhar a entrega, fale com o nosso atendimento${
        d.atendimento ? `: ${telefoneExibidoTira(d.atendimento)}` : " por este WhatsApp"
      }.`,
    );
  return linhas.join("\n");
}

const telefone = (valor: string | null | undefined) => {
  try {
    return normalizarTelefoneMimo(valor ?? "");
  } catch {
    return null;
  }
};

export type CanalAviso =
  { tipo: "conversa" } | { tipo: "telefone"; telefone: string } | { tipo: "nenhum" };

/**
 * Pela fila do painel só quando o lead do pedido tem telefone e quem avisa tem linha de
 * fechamento própria; senão a tela abre o WhatsApp com o telefone do lead ou do faturamento.
 */
export function canalAviso(
  telefoneLead: string | null | undefined,
  telefoneFaturamento: string | null | undefined,
  linhaPropria: boolean,
): CanalAviso {
  const lead = telefone(telefoneLead);
  if (lead && linhaPropria) return { tipo: "conversa" };
  const destino = lead ?? telefone(telefoneFaturamento);
  return destino ? { tipo: "telefone", telefone: destino } : { tipo: "nenhum" };
}

/** Chaves de solicitação da fila (mimo_agente_fila é única por empresa e solicitação). */
export async function chavesAviso(pedidoId: string, status: StatusAviso) {
  return Promise.all(
    Array.from({ length: TENTATIVAS_AVISO }, async (_, i) => {
      const h = await hashTokenMimo(`mimo-aviso-cliente:${pedidoId}:${status}:${i}`);
      const variante = (8 | (parseInt(h[16], 16) & 3)).toString(16);
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
    }),
  );
}

export type FilaAviso = { solicitacao: string; estado: string; reservada_em: string | null };
export type SituacaoAviso = "enviar" | "enviado" | "incerto" | "em_andamento" | "esgotado";

/** Enviado ou incerto nunca reenvia; falha ou cancelamento libera a próxima chave. */
export function decidirAviso(chaves: string[], fila: FilaAviso[], agora = Date.now()) {
  const linhas = fila.filter((l) => chaves.includes(l.solicitacao));
  const tem = (f: (l: FilaAviso) => boolean) => linhas.some(f);
  if (tem((l) => l.estado === "enviada")) return { situacao: "enviado" as const };
  if (tem((l) => l.estado === "enviando" || l.estado === "incerta"))
    return { situacao: "incerto" as const };
  if (
    tem(
      (l) =>
        l.estado === "pendente" ||
        (l.estado === "reservada" && agora - Date.parse(l.reservada_em ?? "") < RESERVA_MS),
    )
  )
    return { situacao: "em_andamento" as const };
  const chave = chaves.find((c) => !linhas.some((l) => l.solicitacao === c));
  return chave ? { situacao: "enviar" as const, chave } : { situacao: "esgotado" as const };
}
