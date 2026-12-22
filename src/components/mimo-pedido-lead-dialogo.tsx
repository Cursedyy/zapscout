import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { atualizarConsultasMimo } from "@/lib/mimo-cache";
import type { MimoLead } from "@/lib/mimo-leads";
import type { PedidoSalvo } from "@/lib/mimo-pedido";
import { emitirPropostaMimo, listarPedidosMimo } from "@/lib/mimo-pedido.functions";
import { filtroPedidosSchema } from "@/lib/mimo-tira-regras";
import { tiraOptions } from "@/lib/mimo-tira.queries";
import { MENSAGENS_ENVIO_MIMO } from "@/lib/mimo-whatsapp";
import { enviarMensagemLeadMimo } from "@/lib/mimo-whatsapp.functions";
import { mensagemErro } from "@/lib/traduzir-erro";
import { MimoCarregando } from "./mimo-carregando";
import { EditorPedido } from "./mimo-pedido-editor";
import { MimoAviso } from "./mimo-ui";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

type Aviso = { tom: "ativo" | "erro"; texto: string };

const etapas = {
  relendo: "Carregando o pedido salvo…",
  enviando: "Salvando e enviando a proposta no chat…",
};

function textoErro(e: unknown) {
  const texto = mensagemErro(e, MENSAGENS_ENVIO_MIMO.erro);
  if (texto === "Acesso negado.")
    return "Só quem responde por este lead (ou a gestão) emite a proposta.";
  // Queda de conexão ou do servidor chega como texto técnico: inglês, HTML ou JSON.
  return e instanceof TypeError || /^\s*[<[{]/.test(texto) ? MENSAGENS_ENVIO_MIMO.erro : texto;
}

/** Tira-pedido de um lead por cima da tela de Leads, com envio da proposta na conversa dele. */
export function PedidoLeadDialogo({
  lead,
  usuarioId,
  onClose,
}: {
  lead: MimoLead;
  usuarioId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  // Sem suspense: um erro aqui não pode trocar a tela de Leads inteira.
  const tira = useQuery(tiraOptions);
  const listar = useServerFn(listarPedidosMimo);
  const emitir = useServerFn(emitirPropostaMimo);
  const enviar = useServerFn(enviarMensagemLeadMimo);
  const [pedido, setPedido] = useState<PedidoSalvo | null>(null);
  const [etapa, setEtapa] = useState<keyof typeof etapas | null>(null);
  const [naoRelido, setNaoRelido] = useState("");
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const tentativa = useRef<{ versao: string; propostaId: string; solicitacao: string }>(undefined);

  function atualizarTelas() {
    // Fora do filtro da lista, a conversa atrás do pop-up segue aberta por esta consulta.
    client.setQueryData(["mimo-lead-atendimento", usuarioId, lead.id], lead);
    void atualizarConsultasMimo(client);
  }

  /** Salvar só devolve o id: a versão que vale para editar e emitir vem desta leitura. */
  async function reler(id: string) {
    atualizarTelas();
    const busca = pedido?.id === id ? String(pedido.numero) : "";
    const lista = await listar({ data: filtroPedidosSchema.parse({ busca }) }).catch(() => null);
    const atual = lista?.itens.find((p) => p.id === id);
    if (atual) setPedido(atual);
    setNaoRelido(atual ? "" : id);
    return atual;
  }

  async function recarregar(id = pedido?.id) {
    if (!id) return;
    setEtapa("relendo");
    await reler(id);
    setEtapa(null);
  }

  async function enviarProposta(atual: PedidoSalvo): Promise<Aviso> {
    if (atual.lead_id !== lead.id)
      return { tom: "erro", texto: "Este pedido é de outro cliente; a proposta não foi enviada." };
    try {
      const versao = `${atual.id}:${atual.versao}`;
      if (tentativa.current?.versao !== versao) {
        const { id } = await emitir({ data: { id: atual.id, versao: atual.versao } });
        tentativa.current = { versao, propostaId: id, solicitacao: crypto.randomUUID() };
      }
      const { propostaId, solicitacao } = tentativa.current;
      const { estado } = await enviar({
        data: { leadId: lead.id, solicitacao, tipo: "proposta", propostaId },
      });
      // Sem resposta certa, a mesma solicitação só consulta aquele envio; uma nova mandaria de novo.
      if (estado !== "incerta" && estado !== "em_andamento")
        tentativa.current = { versao, propostaId, solicitacao: crypto.randomUUID() };
      return estado === "enviada"
        ? {
            tom: "ativo",
            texto: `Proposta enviada no chat de ${lead.nome_empresa}. Feche para ver a conversa.`,
          }
        : { tom: "erro", texto: MENSAGENS_ENVIO_MIMO[estado] };
    } catch (e) {
      return { tom: "erro", texto: textoErro(e) };
    }
  }

  async function enviarNoChat({ id, versao }: { id: string; versao?: number }) {
    setAviso(null);
    setEtapa("enviando");
    const atual = await reler(id);
    setAviso(
      !atual
        ? { tom: "erro", texto: "A proposta não foi enviada." }
        : // Sem salvar agora, só vai ao cliente a versão que estava na tela.
          versao !== undefined && atual.versao !== versao
          ? {
              tom: "erro",
              texto:
                "Este pedido foi alterado por outra pessoa; a proposta não foi enviada. Confira a versão atual e envie de novo.",
            }
          : await enviarProposta(atual),
    );
    atualizarTelas();
    setEtapa(null);
  }

  return (
    // Durante o envio não fecha: uma falha passaria despercebida.
    <Dialog open onOpenChange={(v) => !v && etapa !== "enviando" && onClose()}>
      <DialogContent
        className="mimo-tira flex h-[95dvh] w-[calc(100vw-2rem)] max-w-7xl flex-col gap-0 overflow-hidden p-0"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="border-b py-4 pl-4 pr-12 text-left md:pl-6">
          <DialogTitle>Montar pedido · {lead.nome_empresa}</DialogTitle>
          <DialogDescription className="sr-only">
            Monte o pedido e envie a proposta na conversa deste lead.
          </DialogDescription>
        </DialogHeader>
        {/* O resumo do editor se mede pela janela inteira; aqui, pela altura do pop-up. */}
        <div className="min-h-0 flex-1 overflow-y-auto xl:[&_aside]:max-h-[calc(95dvh-5.75rem)]">
          {/* Margem por dentro: na área que rola, ela afastaria do topo o cabeçalho fixo da tabela. */}
          <div className="space-y-4 p-4 md:p-6">
            {aviso && (
              <MimoAviso tom={aviso.tom} role={aviso.tom === "erro" ? "alert" : "status"}>
                {aviso.texto}
              </MimoAviso>
            )}
            {etapa ? (
              <MimoAviso>{etapas[etapa]}</MimoAviso>
            ) : naoRelido ? (
              <MimoAviso tom="erro" role="alert">
                O pedido foi salvo, mas não foi possível recarregá-lo.{" "}
                <Button variant="outline" size="sm" onClick={() => void recarregar(naoRelido)}>
                  Tentar de novo
                </Button>
              </MimoAviso>
            ) : tira.data ? (
              <EditorPedido
                embutido
                key={pedido ? `${pedido.id}:${pedido.versao}` : "novo"}
                contexto={{
                  ...tira.data,
                  leads: [lead, ...tira.data.leads.filter((l) => l.id !== lead.id)],
                }}
                leadInicial={lead}
                atual={pedido}
                onClose={onClose}
                onSaved={(salvo) => {
                  setAviso(null);
                  void recarregar(salvo?.id);
                }}
                refresh={atualizarTelas}
                // Os mesmos cargos que o servidor aceita no envio pelo chat.
                onEnviarNoChat={
                  ["administrador", "gestor", "vendedor"].includes(tira.data.papel)
                    ? enviarNoChat
                    : undefined
                }
              />
            ) : tira.isError ? (
              <MimoAviso tom="erro" role="alert">
                Não foi possível abrir o Tira-pedido. Feche esta janela e tente de novo.
              </MimoAviso>
            ) : (
              <MimoCarregando />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
