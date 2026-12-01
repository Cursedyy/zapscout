import { z } from "zod";
import { cfopOmieSchema, codigoOmieSchema, type MudancaCfop, type PedidoOmie } from "./mimo-omie";

/**
 * Alteração real de CFOP no OMIE, travada em um único pedido de teste (migração 0074).
 *
 * Contrato conferido na documentação oficial de Pedidos de Venda (AlterarPedidoVenda):
 * - o pedido é localizado por `cabecalho.codigo_pedido` e a tag `numero_pedido` é recusada;
 * - cada item é localizado por `det[].ide.codigo_item`;
 * - `det[].imposto` deve ser enviado para que os impostos sejam respeitados como estão; sem ele o
 *   OMIE escolhe a regra de imposto de novo (é o que "desconfigura a nota" na troca manual);
 * - campos só de consulta não podem ser enviados (lista abaixo).
 * A documentação não diz o que acontece com itens não enviados: por isso todos os itens vão.
 */
export const autorizarTesteSchema = z
  .object({ pedidoId: codigoOmieSchema, confirmacao: z.literal("AUTORIZO") })
  .strict();
export const aplicarCfopSchema = z
  .object({ previaId: z.string().uuid(), confirmar: z.literal(true) })
  .strict();

const CABECALHO_SO_CONSULTA = [
  "numero_pedido",
  "encerrado",
  "enc_motivo",
  "enc_data",
  "enc_hora",
  "enc_user",
  "origem_pedido",
];
const IDE_SO_CONSULTA = ["id_ordem_producao", "regra_impostos"];
const IMPOSTO_SO_CONSULTA = ["icms_efet", "cbs", "ibs", "ibs_cbs", "trib_reg"];
const TRIBUTAVEL_ACEITO = ["cUnidTrib", "nQuantTrib", "cEanTrib"];
type Objeto = Record<string, unknown>;
const objeto = (v: unknown): v is Objeto =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/** Documento com o CFOP já trocado -> corpo do AlterarPedidoVenda, sem os campos só de consulta. */
export function payloadAlteracaoCfop(documento: PedidoOmie) {
  const p = structuredClone(documento) as unknown as Objeto;
  delete p.infoCadastro;
  // Totais são calculados pelo OMIE; a conferência posterior compara o resultado.
  delete p.total_pedido;
  const cabecalho = p.cabecalho as Objeto;
  for (const c of CABECALHO_SO_CONSULTA) delete cabecalho[c];
  // Parcelas só são enviadas na condição personalizada ("999"); nas demais o OMIE preenche.
  if (cabecalho.codigo_parcela !== "999") delete p.lista_parcelas;
  for (const item of p.det as Objeto[]) {
    const ide = item.ide as Objeto;
    for (const c of IDE_SO_CONSULTA) delete ide[c];
    const imposto = item.imposto as Objeto;
    for (const c of IMPOSTO_SO_CONSULTA) delete imposto[c];
    if (objeto(item.tributavel))
      item.tributavel = Object.fromEntries(
        Object.entries(item.tributavel).filter(([k]) => TRIBUTAVEL_ACEITO.includes(k)),
      );
  }
  return p;
}

export type DiferencaOmie = { caminho: string; antes: string; depois: string };
const IGNORAR_CADASTRO = /^infoCadastro\.(dAlt|hAlt|uAlt)$/;
const curto = (v: unknown) => {
  const t = v === undefined ? "(ausente)" : typeof v === "string" ? v : JSON.stringify(v);
  return t.length > 60 ? `${t.slice(0, 57)}...` : t;
};

function folhas(valor: unknown, prefixo: string, saida: Map<string, unknown>) {
  if (Array.isArray(valor)) {
    if (!valor.length) saida.set(prefixo, []);
    valor.forEach((v, i) => folhas(v, `${prefixo}[${i + 1}]`, saida));
  } else if (objeto(valor)) {
    const chaves = Object.keys(valor);
    if (!chaves.length) saida.set(prefixo, {});
    for (const k of chaves) folhas(valor[k], prefixo ? `${prefixo}.${k}` : k, saida);
  } else saida.set(prefixo, valor);
}

/** Folhas do pedido, com os itens identificados pelo código do item (não pela posição). */
function mapa(pedido: PedidoOmie) {
  const saida = new Map<string, unknown>();
  const { det, ...resto } = pedido as PedidoOmie & Objeto;
  folhas(resto, "", saida);
  for (const item of det) folhas(item, `item ${item.ide.codigo_item}`, saida);
  return saida;
}

/**
 * Compara o pedido antes e depois da alteração. Devolve o que mudou ALÉM do CFOP pedido (ou o
 * CFOP que não foi aplicado). Lista vazia = só o CFOP mudou. Ignora o carimbo de alteração.
 */
export function diferencasAposCfop(antes: PedidoOmie, depois: PedidoOmie, mudancas: MudancaCfop[]) {
  const a = mapa(antes);
  const d = mapa(depois);
  const esperado = new Map(mudancas.map((m) => [`item ${m.itemId}.produto.cfop`, m.novo]));
  const diferencas: DiferencaOmie[] = [];
  for (const caminho of [...new Set([...a.keys(), ...d.keys()])].sort()) {
    if (IGNORAR_CADASTRO.test(caminho)) continue;
    const va = a.get(caminho);
    const vd = d.get(caminho);
    const novo = esperado.get(caminho);
    if (novo !== undefined) {
      if (cfopOmieSchema.safeParse(vd).data !== novo)
        diferencas.push({
          caminho: `${caminho} (CFOP não aplicado)`,
          antes: curto(va),
          depois: curto(vd),
        });
      continue;
    }
    if (JSON.stringify(va) !== JSON.stringify(vd))
      diferencas.push({ caminho, antes: curto(va), depois: curto(vd) });
  }
  return diferencas;
}

export type ResultadoEscrita = "aplicada" | "divergente" | "recusada" | "incerta";
export const MENSAGEM_ESCRITA: Record<ResultadoEscrita, string> = {
  aplicada:
    "CFOP alterado no OMIE. A conferência não encontrou nenhuma outra mudança no pedido: impostos e demais dados continuam iguais.",
  divergente:
    "O OMIE aceitou a alteração, mas outros campos do pedido também mudaram. Confira a lista abaixo com a contabilidade antes de faturar.",
  recusada: "O OMIE recusou a alteração. Nada foi gravado no pedido.",
  incerta:
    "Não houve confirmação do OMIE. A alteração pode ou não ter sido gravada: abra o pedido no OMIE e confira antes de qualquer nova tentativa.",
};
export type TesteEscrita = {
  pedidoId: number;
  estado: "autorizado" | "expirado" | "em_andamento" | ResultadoEscrita;
  expiraEm: string;
  detalhe: DiferencaOmie[];
  mensagem: string;
};
