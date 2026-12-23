import { ComprovantesPix } from "@/components/mimo-pedido-comprovante-pix";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useMimoDebounce } from "@/lib/use-mimo-debounce";
import { MimoClientePicker } from "@/components/mimo-cliente-picker";
import { filtrarClientesTira, type ClienteTira } from "@/lib/mimo-tira-clientes";
import { useState, useEffect, useRef } from "react";
import { atualizarPedidoAutomatico } from "@/lib/mimo-pedido-automatico";
import { ultimaEntregaClienteMimo } from "@/lib/mimo-frete.functions";
import { useServerFn } from "@tanstack/react-start";
import { AcoesPedido, HistoricoPedido, PropostasPedido } from "@/components/mimo-pedido-acoes";
import { SituacaoPagamentoFrete } from "@/components/mimo-pedido-situacao";
import { TabelaProdutosPedido } from "@/components/mimo-pedido-itens";
import { comCaixas, type Embalagem } from "@/lib/mimo-pedido-embalagem";
import { SuframaPedido } from "@/components/mimo-pedido-suframa";
import { PoliticaCreditoPedido, useContextoCredito } from "@/components/mimo-pedido-credito";
import {
  Plus,
  Gift,
  Save,
  ArrowLeft,
  FileDown,
  Copy,
  MessageCircle,
  Check,
  X,
  Percent,
  AlertTriangle,
  CheckCircle2,
  StickyNote,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Escolha, MimoLeadEditor } from "@/components/mimo-lead-editor";
import { CampoNumero, LogisticaPedido } from "@/components/mimo-pedido-logistica";
import {
  adicionarDiaBoleto,
  aplicarDescontoPix,
  calcularPedido,
  CAMPOS_FATURAMENTO,
  carregarModelo,
  catalogoDaTabela,
  cobreDescontoPix,
  DIA_BOLETO_MAXIMO,
  dinheiro,
  itemDeProduto,
  produtoVendavel,
  produtosSemEstoqueDoModelo,
  LIMITES_FATURAMENTO,
  modeloAmostra,
  novoPedidoComercial,
  PARCELAS_SEM_JUROS,
  pendenciasPedido,
  PRAZOS_BOLETO,
  removerDescontoPixAutomatico,
  removerDiaBoleto,
  trocarFormaPagamento,
  trocarParcelasCartao,
  trocarTabela,
  PEDIDO_MINIMO_DISTRIBUIDOR,
  validarSalvar,
  STATUS,
  vencimentosBoleto,
  type Faturamento,
  type Pedido,
  type PedidoSalvo,
} from "@/lib/mimo-pedido";
import {
  carregarTiraMimo,
  buscarClientesTiraMimo,
  historicoPedidoMimo,
  receberPedidoMimo,
  salvarPedidoMimo,
} from "@/lib/mimo-pedido.functions";
import {
  opcoesStatus,
  podeEditarComercial,
  podeEditarPedido,
  ehGestao,
  itemDeBrinde,
  podeConfirmarRecebimento,
  podeVerProposta,
} from "@/lib/mimo-tira-regras";
import { gerarPdfProposta, mensagemWhatsApp, linkWhatsApp } from "@/lib/mimo-proposta";
import { useMimoRascunho } from "@/lib/use-mimo-rascunho";
import { mensagemPedirDadosPedido } from "@/lib/mimo-pedidos-dados-lead";
export type ContextoTira = Awaited<ReturnType<typeof carregarTiraMimo>>;

const AVISO_MS = 3000;

export function EditorPedido({
  contexto,
  atual,
  onClose,
  onSaved,
  refresh,
  leadInicial,
  embutido = false,
  onEnviarNoChat,
}: {
  leadInicial?: {
    id: string;
    nome_empresa: string;
    responsavel_id: string | null;
  };
  contexto: ContextoTira;
  atual: PedidoSalvo | null;
  onClose: () => void;
  onSaved: (salvo?: { id: string; novo: boolean }) => void;
  refresh: () => void;
  /** Dentro do pop-up de um lead: cliente travado, sem "voltar" e rascunho separado por lead. */
  embutido?: boolean;
  /**
   * Oferece "Enviar proposta no chat"; recebe o pedido já salvo, no lugar de onSaved.
   * Sem nada a salvar, leva a versão que está na tela.
   */
  onEnviarNoChat?: (salvo: { id: string; novo: boolean; versao?: number }) => Promise<void>;
}) {
  const [p, setP] = useState<Pedido>(() =>
    atual
      ? structuredClone(atual.documento)
      : {
          ...novoPedidoComercial(),
          ...(leadInicial
            ? {
                leadId: leadInicial.id,
                cliente: leadInicial.nome_empresa,
                responsavelId: leadInicial.responsavel_id,
              }
            : {}),
        },
  );
  const [id, setId] = useState(atual?.id ?? crypto.randomUUID());
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [tab, setTab] = useState("itens");
  const [novoLead, setNovoLead] = useState(false);
  const [modelo, setModelo] = useState("");
  const [produto, setProduto] = useState("");
  const [brinde, setBrinde] = useState("");
  const [manual, setManual] = useState("");
  const [brindeReutilizavel, setBrindeReutilizavel] = useState("");
  const [painel, setPainel] = useState<"brinde" | "desconto" | "linha" | null>(null);
  const [tipoBrinde, setTipoBrinde] = useState<"catalogo" | "cadastrado" | "externo">("catalogo");
  const [aviso, setAviso] = useState("");
  const [verObservacoes, setVerObservacoes] = useState(false);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(""), AVISO_MS);
    return () => clearTimeout(t);
  }, [aviso]);
  const editavel = !atual || podeEditarPedido(contexto.papel, atual.status);
  // Gestão editando pedido já faturado, enviado, entregue ou cancelado: o estado não muda.
  const edicaoForaDoFluxo = !!atual && !podeEditarComercial(atual.status) && editavel;
  // Sem escolha, o pedido responde ao responsável do cliente; só a gestão define outro.
  const equipe = Object.fromEntries(contexto.responsaveis.map((r) => [r.id, r.nome]));
  const opcoesResponsavel = {
    "": `Mesmo do cliente (${p.responsavelId ? (equipe[p.responsavelId] ?? "membro inativo") : "sem responsável"})`,
    ...equipe,
    ...(p.responsavelPedidoId && !equipe[p.responsavelPedidoId]
      ? { [p.responsavelPedidoId]: "Responsável atual (inativo)" }
      : {}),
  };
  const [buscaCliente, setBuscaCliente] = useState("");
  const telaRascunho = { tab, modelo, produto, brinde, manual, brindeReutilizavel, buscaCliente };
  const baseRascunho = useRef(JSON.stringify({ pedidoId: id, documento: p, tela: telaRascunho }));
  const rascunho = useMimoRascunho({
    escopo: {
      empresaId: contexto.empresaId,
      usuarioId: contexto.usuarioId,
      papel: contexto.papel,
      pedidoRef: atual?.id ?? null,
      leadRef: embutido && !atual ? leadInicial?.id : undefined,
    },
    valor: { pedidoId: id, documento: p, tela: telaRascunho },
    base: baseRascunho.current,
    versaoBase: atual?.versao ?? 0,
    editavel,
    leadInicial: leadInicial?.id,
    restaurar: (r) => {
      setP({
        ...r.documento,
        ...(atual ? { status: atual.status, leadId: atual.lead_id } : {}),
        // O lead pode ter sido assumido na ficha depois do rascunho.
        ...(embutido && !atual && leadInicial ? { responsavelId: leadInicial.responsavel_id } : {}),
      });
      if (!atual) setId(r.pedidoId);
      setTab(r.tela.tab);
      setModelo(r.tela.modelo);
      setProduto(r.tela.produto);
      setBrinde(r.tela.brinde);
      setManual(r.tela.manual);
      setBrindeReutilizavel(r.tela.brindeReutilizavel);
      setBuscaCliente(r.tela.buscaCliente);
    },
  });
  const buscaClienteDebounced = useMimoDebounce(buscaCliente);
  const buscarCliente = useServerFn(buscarClientesTiraMimo);
  const clientesQuery = useQuery({
    queryKey: ["mimo-tira-clientes", contexto.usuarioId, buscaClienteDebounced],
    queryFn: () => buscarCliente({ data: { busca: buscaClienteDebounced } }),
    enabled: !atual && buscaClienteDebounced.trim().length >= 2,
    placeholderData: keepPreviousData,
  });
  // O lead escolhido fica guardado: ele pode sair da lista quando a busca muda.
  const [clienteEscolhido, setClienteEscolhido] = useState<ClienteTira | null>(null);
  const clientesDisponiveis: ClienteTira[] = [
    ...(clienteEscolhido ? [clienteEscolhido] : []),
    ...contexto.leads,
    ...(clientesQuery.data ?? []),
  ];
  const opcoesCliente =
    buscaCliente.trim().length >= 2
      ? filtrarClientesTira([...(clientesQuery.data ?? []), ...contexto.leads], buscaCliente).slice(
          0,
          50,
        )
      : contexto.leads;
  const [valorRecebido, setValorRecebido] = useState<number | null>(atual?.total ?? null);
  const salvar = useServerFn(salvarPedidoMimo),
    receber = useServerFn(receberPedidoMimo);
  let resultado: ReturnType<typeof calcularPedido> | null = null;
  try {
    resultado = calcularPedido(p);
  } catch {}
  const pendencias = pendenciasPedido(p, atual?.pix ?? null);
  const catalogo = catalogoDaTabela(contexto.catalogo, p.tabela);
  const alterar = (v: Partial<Pedido>) => {
    if (!editavel) return;
    try {
      setP(atualizarPedidoAutomatico(p, v, contexto.caixas));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Confira os valores do pedido.");
    }
  };
  // Forma, parcelas e desconto automático do Pix mudam juntos (regras puras em mimo-pedido.ts).
  const alterarPagamento = (novo: Pedido) =>
    alterar({
      pagamento: novo.pagamento,
      ...(novo.descontoGeral !== p.descontoGeral ? { descontoGeral: novo.descontoGeral } : {}),
      descontoPixAutomatico: novo.descontoPixAutomatico,
    });
  const cliente = clientesDisponiveis.find((l) => l.id === p.leadId);
  const executar = async (fn: () => Promise<void>) => {
    setErro("");
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      const m = e instanceof Error ? e.message.trim() : "";
      // Erros de esquema chegam como JSON técnico; mostra orientação legível.
      setErro(
        !m
          ? "Não foi possível concluir."
          : m.startsWith("[") || m.startsWith("{")
            ? "Há campos inválidos no pedido. Confira itens, valores e endereço."
            : m,
      );
    } finally {
      setOcupado(false);
    }
  };
  function adicionar(codigo: string, bonificado = false, quantidade = 1, embalagem?: Embalagem) {
    try {
      const pr = catalogo.find((x) => x.codigo === codigo);
      if (!pr) throw new Error("Escolha um produto.");
      const item = itemDeProduto(pr, quantidade, bonificado);
      alterar({
        itens: [
          ...p.itens,
          embalagem && !bonificado ? comCaixas(item, pr, embalagem.tipo, embalagem.caixas) : item,
        ],
      });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Produto indisponível.");
    }
  }
  function adicionarBrinde() {
    if (tipoBrinde === "catalogo") return adicionar(brinde, true);
    if (tipoBrinde === "cadastrado") {
      const b = contexto.brindes.find((b) => b.id === brindeReutilizavel);
      if (b) alterar({ itens: [...p.itens, itemDeBrinde(b)] });
      else setErro("Selecione um brinde.");
      return;
    }
    if (!manual.trim()) {
      setErro("Informe o nome do brinde.");
      return;
    }
    alterar({
      itens: [
        ...p.itens,
        {
          id: crypto.randomUUID(),
          codigo: "",
          nome: manual.trim(),
          unidade: "Unidade",
          tipo: "outro",
          quantidade: 1,
          precoOriginal: 0,
          precoNegociado: 0,
          desconto: { modo: "percentual", valor: 0 },
          brinde: true,
          custoInterno: null,
          pesoG: null,
          envioSeparado: true,
        },
      ],
    });
    setManual("");
  }
  const [prazoLivre, setPrazoLivre] = useState("");
  // Os auxiliares validam, ordenam e impedem lista vazia, repetida ou acima de 6 vencimentos.
  function alterarDiasBoleto(calcular: () => string[]) {
    try {
      const diasBoleto = calcular();
      setErro("");
      alterar({ pagamento: { ...p.pagamento, diasBoleto } });
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Confira os vencimentos do boleto.");
      return false;
    }
  }
  function adicionarPrazoLivre() {
    if (alterarDiasBoleto(() => adicionarDiaBoleto(p.pagamento.diasBoleto, prazoLivre)))
      setPrazoLivre("");
  }
  const alterarFaturamento = (campo: keyof Faturamento, valor: string) =>
    alterar({ faturamento: { ...p.faturamento, [campo]: valor } });
  const buscarEntrega = useServerFn(ultimaEntregaClienteMimo);
  const entrega = useQuery({
    queryKey: ["mimo-ultima-entrega", contexto.usuarioId, p.leadId],
    queryFn: () => buscarEntrega({ data: { leadId: p.leadId! } }),
    enabled: !atual && !!p.leadId,
    staleTime: 300000,
    retry: false,
  });
  const preenchido = useRef<string | null>(null);
  useEffect(() => {
    preenchido.current = null;
  }, [p.leadId]);
  useEffect(() => {
    if (
      !atual &&
      entrega.data &&
      entrega.data.leadId === p.leadId &&
      preenchido.current !== p.leadId
    ) {
      preenchido.current = p.leadId;
      const dados = entrega.data;
      setP((atual) =>
        atual.leadId === dados.leadId
          ? {
              ...atual,
              destinoCep: atual.destinoCep || dados.destinoCep,
              endereco: atual.endereco || dados.endereco,
            }
          : atual,
      );
    }
  }, [entrega.data, p.leadId, atual]);
  const dadosProposta = {
    numero: atual ? String(atual.numero) : "RASCUNHO NÃO SALVO",
    versao: atual?.versao ?? 0,
    cliente: cliente?.nome_empresa ?? p.cliente,
    pedido: p,
  };
  const mensagemGerada = mensagemWhatsApp(dadosProposta);
  const [mensagemEditada, setMensagemEditada] = useState<{
    pedidoId: string;
    texto: string;
  } | null>(null);
  // Edição vale só para este pedido; outro pedido sempre parte do texto gerado.
  const mensagemCliente = mensagemEditada?.pedidoId === id ? mensagemEditada.texto : mensagemGerada;
  const salvoIgual = !!atual && JSON.stringify(p) === JSON.stringify(atual.documento);
  const credito = useContextoCredito(contexto, atual, p);
  const bloqueioSalvar = !contexto.disponivel
    ? "Gravação indisponível neste ambiente: o pedido não pode ser salvo agora."
    : !editavel
      ? "Este pedido não pode mais ser editado."
      : rascunho.bloqueado
        ? "Conclua a recuperação do rascunho antes de salvar."
        : "";
  const naoPodeSalvar = !contexto.disponivel || ocupado || !editavel || rascunho.bloqueado;
  const gravar = async () => {
    // Pré-checagem local: o servidor repete todas as validações.
    validarSalvar(p, atual?.pix ?? null);
    const r = await salvar({
      data: { id, versao: atual?.versao ?? 0, pedido: p },
    });
    rascunho.limpar();
    return { id: r.id, novo: !atual };
  };
  const salvarPedido = () => void executar(async () => onSaved(await gravar()));
  const enviarNoChat = () =>
    void executar(async () =>
      onEnviarNoChat?.(
        atual && salvoIgual ? { id: atual.id, novo: false, versao: atual.versao } : await gravar(),
      ),
    );
  // Mesma regra do servidor ao emitir a proposta.
  const podeEnviar = podeVerProposta(contexto.papel, contexto.usuarioId, p.responsavelId);
  // Sem nada a salvar, pedido fechado para edição também pode ir ao cliente. Rascunho por recuperar
  // segura o envio: pode ter mudanças que ainda não estão na versão salva.
  const naoPodeEnviar =
    !podeEnviar ||
    (salvoIgual ? !contexto.disponivel || ocupado || rascunho.bloqueado : naoPodeSalvar);
  const itensVendidos = p.itens.filter((i) => !i.brinde);
  const unidadesPedido = p.itens.reduce((soma, i) => soma + i.quantidade, 0);
  const pesoKg = p.itens.reduce((soma, i) => soma + (i.pesoG ?? 0) * i.quantidade, 0) / 1000;
  const caixasPorTipo = p.volumes.reduce<Record<string, number>>((acc, v) => {
    acc[v.caixa] = (acc[v.caixa] ?? 0) + 1;
    return acc;
  }, {});
  const textoCaixasPedido = Object.entries(caixasPorTipo)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([tipo, n]) => `${n} ${tipo}`)
    .join(" + ");
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {!embutido && (
            <Button variant="ghost" size="icon" aria-label="Voltar aos pedidos" onClick={onClose}>
              <ArrowLeft />
            </Button>
          )}
          <div>
            <h1 className="text-2xl">{atual ? `Pedido #${atual.numero}` : "Novo pedido MiMo"}</h1>
            <p className="text-xs text-muted-foreground">
              {atual
                ? `Versão ${atual.versao} · ${new Date(atual.updated_at).toLocaleString("pt-BR")}`
                : "Rascunho em edição"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={onEnviarNoChat ? "outline" : "default"}
            disabled={naoPodeSalvar}
            onClick={salvarPedido}
          >
            <Save />
            {ocupado ? "Salvando…" : "Salvar pedido"}
          </Button>
          {onEnviarNoChat && (
            <Button disabled={naoPodeEnviar} onClick={enviarNoChat}>
              <Send />
              Enviar proposta no chat
            </Button>
          )}
        </div>
        {(erro || bloqueioSalvar) && (
          <p role="alert" className="basis-full text-right text-sm text-destructive">
            {erro || bloqueioSalvar}
          </p>
        )}
        {onEnviarNoChat && !podeEnviar && (
          <p className="basis-full text-right text-sm text-muted-foreground">
            Só quem responde por este lead (ou a gestão) emite a proposta. Assuma o lead na ficha
            para enviar.
          </p>
        )}
      </header>
      {editavel && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
          <p
            role="status"
            className={rascunho.status === "falha" ? "text-destructive" : "text-muted-foreground"}
          >
            {rascunho.status === "restaurando"
              ? "Recuperando rascunho…"
              : rascunho.status === "salvando"
                ? "Salvando rascunho…"
                : rascunho.mensagem ||
                  "As alterações ficam salvas automaticamente neste navegador."}
          </p>
          <div className="flex gap-2">
            {rascunho.status === "revisar" && (
              <Button variant="outline" onClick={rascunho.recuperar}>
                Recuperar para conferir
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={ocupado}
              onClick={() => {
                if (window.confirm("Descartar apenas as alterações não salvas deste rascunho?")) {
                  rascunho.limpar();
                  onClose();
                }
              }}
            >
              Descartar rascunho
            </Button>
          </div>
        </div>
      )}
      {rascunho.bloqueado ? (
        <p role="status" className="py-8 text-sm text-muted-foreground">
          Aguarde a recuperação ou escolha o que fazer com o rascunho anterior.
        </p>
      ) : (
        <>
          {!contexto.disponivel && (
            <p role="status" className="rounded-md border border-border bg-accent p-3 text-sm">
              Gravação indisponível: as novas estruturas aguardam confirmação do backup e aplicação
              segura. A edição abaixo não cria registros.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <MimoClientePicker
              label="Cliente / lead *"
              selecionado={cliente ?? null}
              rotuloSelecionado={p.cliente}
              opcoes={opcoesCliente}
              busca={buscaCliente}
              onBusca={setBuscaCliente}
              buscando={clientesQuery.isFetching}
              erro={clientesQuery.isError}
              disabled={!!atual || embutido}
              onEscolher={(l) => {
                setClienteEscolhido(l);
                alterar({
                  leadId: l?.id ?? null,
                  cliente: l?.nome_empresa ?? "",
                  responsavelId: l?.responsavel_id ?? null,
                  destinoCep: "",
                  endereco: "",
                  cotacaoId: null,
                  cotacoes: [],
                });
              }}
            />
            {!embutido && (
              <div className="flex items-end">
                <Button
                  variant="outline"
                  disabled={!contexto.disponivel || !editavel}
                  onClick={() => setNovoLead(true)}
                >
                  <Plus />
                  Novo lead
                </Button>
              </div>
            )}
            <Escolha
              label="Responsável pelo pedido"
              value={p.responsavelPedidoId ?? ""}
              disabled={!ehGestao(contexto.papel) || !editavel}
              opcoes={opcoesResponsavel}
              onChange={(v) => alterar({ responsavelPedidoId: v || null })}
            />
            {/* O canal define a tabela de preços do pedido; os demais canais vêm por API (04/12/2026). */}
            <Escolha
              label="Canal da venda"
              value={p.tabela ?? "tele_vendas"}
              disabled={!editavel}
              opcoes={{
                tele_vendas: "Tele vendas",
                distribuidor_regional: `Distribuidor Regional (mínimo ${dinheiro(PEDIDO_MINIMO_DISTRIBUIDOR)})`,
              }}
              onChange={(v) => {
                try {
                  setErro("");
                  alterar(
                    trocarTabela(
                      p,
                      v === "distribuidor_regional" ? v : undefined,
                      contexto.catalogo,
                    ),
                  );
                } catch (e) {
                  setErro(e instanceof Error ? e.message : "Não foi possível trocar o canal.");
                }
              }}
            />
          </div>
          <AcoesPedido
            atual={atual}
            pedido={p}
            contexto={contexto}
            igual={salvoIgual}
            ocupado={ocupado}
            executar={executar}
            onSaved={onSaved}
            credito={credito}
          />
          {atual && <SituacaoPagamentoFrete pedido={atual} />}
          {!editavel && (
            <p role="status" className="text-sm text-muted-foreground">
              Pedido {STATUS[p.status]}: edição comercial bloqueada.
            </p>
          )}
          {edicaoForaDoFluxo && (
            <p role="status" className="text-sm text-[var(--warning)]">
              Pedido {STATUS[p.status]}: você pode editar (administração e gestão), e o estado
              continua {STATUS[p.status]}. Cada alteração fica no histórico; confira NF e Omie se
              mudar valores.
            </p>
          )}
          <div className="space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_17rem] xl:items-start xl:gap-6 xl:space-y-0">
            <div className="min-w-0 space-y-6">
              <Tabs value={tab} onValueChange={setTab}>
                <TabsList className="h-auto w-full justify-start overflow-x-auto">
                  <TabsTrigger value="itens">Produtos e brindes</TabsTrigger>
                  <TabsTrigger value="logistica">Entrega e frete</TabsTrigger>
                  <TabsTrigger value="pagamento">Pagamento</TabsTrigger>
                  <TabsTrigger value="proposta">Proposta</TabsTrigger>
                  <TabsTrigger value="historico" disabled={!atual}>
                    Histórico
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="itens" className="space-y-5 pt-3">
                  <fieldset disabled={!editavel} className="space-y-5 min-w-0">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Escolha
                        label="Modelo de PDV"
                        value={modelo}
                        opcoes={{
                          "": "Escolher modelo",
                          ...Object.fromEntries(contexto.modelos.map((m) => [m.id, m.nome])),
                        }}
                        onChange={(codigo) => {
                          const m = contexto.modelos.find((m) => m.id === codigo);
                          if (
                            !m ||
                            (p.itens.length &&
                              !window.confirm("Substituir os itens pelo modelo escolhido?"))
                          )
                            return;
                          try {
                            alterar({
                              itens: carregarModelo(m, catalogo),
                              volumes: [],
                              // Modelo de amostra marca o pedido como amostra (fora das vendas); outro modelo desmarca.
                              amostra: modeloAmostra(m) || undefined,
                            });
                            setModelo(codigo);
                            const esgotados = produtosSemEstoqueDoModelo(m, catalogo);
                            if (esgotados.length)
                              setErro(
                                `Ficaram fora do pedido por falta de estoque: ${esgotados.join(", ")}.`,
                              );
                          } catch (e) {
                            setErro(e instanceof Error ? e.message : "Modelo indisponivel.");
                          }
                        }}
                      />
                      <label className="flex items-center gap-2 self-end pb-2 text-sm">
                        <input
                          type="checkbox"
                          checked={p.amostra === true}
                          onChange={(e) => alterar({ amostra: e.target.checked || undefined })}
                        />
                        Pedido de amostra · não soma nas vendas
                      </label>
                    </div>
                    <TabelaProdutosPedido
                      catalogo={catalogo}
                      itens={p.itens}
                      totalProdutos={resultado?.produtos ?? null}
                      editavel={editavel}
                      podeVerCustoBrinde={ehGestao(contexto.papel)}
                      onAlterarItens={(itens) => alterar({ itens })}
                      onAdicionarProduto={(codigo, quantidade, embalagem) =>
                        adicionar(codigo, false, quantidade, embalagem)
                      }
                    />
                    <div
                      className="flex flex-wrap gap-2 border-t border-border pt-4"
                      role="group"
                      aria-label="Mais opções do pedido"
                    >
                      {(
                        [
                          ["brinde", "Brinde", Gift],
                          ["desconto", "Desconto", Percent],
                          ["linha", "Outra linha de produto", Plus],
                        ] as const
                      ).map(([chave, rotulo, Icone]) => (
                        <Button
                          key={chave}
                          type="button"
                          size="sm"
                          variant={painel === chave ? "default" : "outline"}
                          aria-expanded={painel === chave}
                          onClick={() => setPainel(painel === chave ? null : chave)}
                        >
                          <Icone />
                          {rotulo}
                        </Button>
                      ))}
                    </div>
                    {painel === "brinde" && (
                      <section
                        aria-label="Adicionar brinde"
                        className="grid gap-3 rounded-lg border border-border bg-card p-4 duration-150 animate-in fade-in-0 motion-reduce:animate-none sm:grid-cols-[12rem_1fr_auto] sm:items-end"
                      >
                        <Escolha
                          label="Tipo de brinde"
                          value={tipoBrinde}
                          opcoes={{
                            catalogo: "Produto do catálogo",
                            cadastrado: "Brinde cadastrado",
                            externo: "Brinde externo",
                          }}
                          onChange={(v) => setTipoBrinde(v as typeof tipoBrinde)}
                        />
                        {tipoBrinde === "catalogo" && (
                          <Escolha
                            label="Produto"
                            value={brinde}
                            opcoes={{
                              "": "Escolher produto",
                              ...Object.fromEntries(
                                catalogo
                                  .filter(produtoVendavel)
                                  .map((p) => [p.codigo, p.nome]),
                              ),
                            }}
                            onChange={setBrinde}
                          />
                        )}
                        {tipoBrinde === "cadastrado" && (
                          <Escolha
                            label="Brinde"
                            value={brindeReutilizavel}
                            opcoes={{
                              "": "Escolher brinde",
                              ...Object.fromEntries(
                                contexto.brindes.filter((b) => b.ativo).map((b) => [b.id, b.nome]),
                              ),
                            }}
                            onChange={setBrindeReutilizavel}
                          />
                        )}
                        {tipoBrinde === "externo" && (
                          <label className="grid gap-2 text-sm">
                            Nome do brinde
                            <Input
                              aria-label="Nome do brinde externo"
                              placeholder="Ex.: ecobag"
                              value={manual}
                              onChange={(e) => setManual(e.target.value)}
                            />
                          </label>
                        )}
                        <Button type="button" onClick={adicionarBrinde}>
                          <Gift />
                          Adicionar
                        </Button>
                        {tipoBrinde === "externo" && (
                          <p className="text-xs text-muted-foreground sm:col-span-3">
                            Brinde externo é enviado separado, fora das caixas e do frete.
                          </p>
                        )}
                      </section>
                    )}
                    {painel === "desconto" && (
                      <section
                        aria-label="Desconto no pedido"
                        className="grid gap-3 rounded-lg border border-border bg-card p-4 duration-150 animate-in fade-in-0 motion-reduce:animate-none sm:grid-cols-2"
                      >
                        <Escolha
                          label="Tipo de desconto"
                          value={p.descontoGeral.modo}
                          opcoes={{
                            percentual: "Percentual sobre produtos",
                            fixo: "Valor fixo sobre produtos",
                          }}
                          onChange={(v) =>
                            alterar({
                              descontoGeral: {
                                modo: v as "fixo" | "percentual",
                                valor: 0,
                              },
                              // Desconto digitado pelo vendedor não sai ao trocar a forma de pagamento.
                              descontoPixAutomatico: undefined,
                            })
                          }
                        />
                        <CampoNumero
                          imediato
                          label={`Valor do desconto (${p.descontoGeral.modo === "fixo" ? "R$" : "%"})`}
                          moeda
                          valor={p.descontoGeral.valor}
                          onChange={(v) =>
                            alterar({
                              descontoGeral: { ...p.descontoGeral, valor: v ?? 0 },
                              descontoPixAutomatico: undefined,
                            })
                          }
                        />
                        <SuframaPedido
                          leadId={p.leadId}
                          valor={p.suframa}
                          desconto={resultado?.descontoSuframa ?? 0}
                          editavel={editavel}
                          onChange={(suframa) => alterar({ suframa })}
                        />
                      </section>
                    )}
                    {painel === "linha" && (
                      <section
                        aria-label="Outra linha de produto"
                        className="grid gap-3 rounded-lg border border-border bg-card p-4 duration-150 animate-in fade-in-0 motion-reduce:animate-none sm:grid-cols-[1fr_auto] sm:items-end"
                      >
                        <Escolha
                          label="Produto"
                          value={produto}
                          opcoes={{
                            "": "Escolher produto",
                            ...Object.fromEntries(
                              catalogo
                                .filter(produtoVendavel)
                                .map((p) => [p.codigo, `${p.nome} · ${dinheiro(p.preco ?? 0)}`]),
                            ),
                          }}
                          onChange={setProduto}
                        />
                        <Button type="button" onClick={() => adicionar(produto)}>
                          <Plus />
                          Adicionar linha
                        </Button>
                        <p className="text-xs text-muted-foreground sm:col-span-2">
                          Use para repetir um produto que já está na tabela, por exemplo com outro
                          preço.
                        </p>
                      </section>
                    )}
                  </fieldset>
                </TabsContent>
                <TabsContent value="logistica" className="pt-4">
                  <fieldset disabled={!editavel} className="min-w-0">
                    <LogisticaPedido
                      pedido={p}
                      caixas={contexto.caixas}
                      onChange={setP}
                      avisar={setErro}
                      jadlogConfigurada={contexto.jadlogConfigurada ?? false}
                      frenetConfigurada={contexto.frenetConfigurada ?? false}
                      gerenciarOrigem={ehGestao(contexto.papel)}
                      pedidoId={atual?.id}
                      editavel={editavel}
                      usuarioId={contexto.usuarioId}
                    />
                  </fieldset>
                </TabsContent>
                <TabsContent value="pagamento" className="space-y-5 pt-4">
                  <SuframaPedido
                    leadId={p.leadId}
                    valor={p.suframa}
                    desconto={resultado?.descontoSuframa ?? 0}
                    editavel={editavel}
                    onChange={(suframa) => alterar({ suframa })}
                  />
                  <fieldset disabled={!editavel} className="space-y-5 min-w-0">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Escolha
                        label="Forma de pagamento"
                        value={p.pagamento.forma}
                        opcoes={{
                          pix: "PIX antecipado",
                          cartao: "Cartão",
                          boleto: "Boleto",
                        }}
                        onChange={(v) =>
                          alterarPagamento(
                            trocarFormaPagamento(
                              p,
                              v as Pedido["pagamento"]["forma"],
                              contexto.taxas,
                            ),
                          )
                        }
                      />
                      {p.pagamento.forma === "cartao" && (
                        <Escolha
                          label="Parcelamento do cartão"
                          value={String(p.pagamento.parcelas)}
                          opcoes={Object.fromEntries(
                            Array.from({ length: 12 }, (_, i) => [
                              String(i + 1),
                              i + 1 <= PARCELAS_SEM_JUROS
                                ? `${i + 1}x sem juros`
                                : `${i + 1}x com juros · ${(contexto.taxas[i] ?? 0) / 100}%`,
                            ]),
                          )}
                          onChange={(v) =>
                            alterarPagamento(trocarParcelasCartao(p, Number(v), contexto.taxas))
                          }
                        />
                      )}
                      {p.pagamento.forma === "pix" && (
                        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
                          {p.descontoPixAutomatico
                            ? "Pix tem 5% de desconto: aplicado automaticamente no desconto geral."
                            : cobreDescontoPix(p)
                              ? "Pix tem 5% de desconto: o desconto geral informado já é igual ou maior."
                              : "Pix tem 5% de desconto, retirado deste pedido."}
                          {p.descontoPixAutomatico && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7"
                              onClick={() => alterarPagamento(removerDescontoPixAutomatico(p))}
                            >
                              Retirar desconto do Pix
                            </Button>
                          )}
                        </p>
                      )}
                      {p.pagamento.forma === "cartao" && (
                        <p className="text-xs text-muted-foreground sm:col-span-2">
                          1x a {PARCELAS_SEM_JUROS}x sem juros (a MiMo absorve a taxa da maquininha)
                          · {PARCELAS_SEM_JUROS + 1}x+ com juros (taxa repassada ao cliente).
                        </p>
                      )}
                      <details>
                        <summary className="cursor-pointer text-xs">Data de faturamento</summary>{" "}
                        <label className="grid gap-1 text-xs">
                          Faturamento registrado em
                          <Input
                            aria-label="Data de faturamento"
                            type="date"
                            disabled={!ehGestao(contexto.papel)}
                            value={p.pagamento.faturadoEm ?? ""}
                            onChange={(e) =>
                              alterar({
                                pagamento: {
                                  ...p.pagamento,
                                  faturadoEm: e.target.value || null,
                                },
                              })
                            }
                          />
                        </label>
                      </details>
                    </div>
                    {p.pagamento.forma === "boleto" && (
                      <fieldset>
                        <legend className="text-sm">
                          Vencimentos negociados desde o faturamento
                        </legend>
                        <div className="mt-3 flex flex-wrap gap-5">
                          {PRAZOS_BOLETO.map(String).map((d) => (
                            <label key={d} className="flex items-center gap-2 text-sm">
                              <input
                                type="checkbox"
                                checked={p.pagamento.diasBoleto.includes(d)}
                                onChange={(e) => {
                                  const marcado = e.target.checked;
                                  alterarDiasBoleto(() =>
                                    marcado
                                      ? adicionarDiaBoleto(p.pagamento.diasBoleto, d)
                                      : removerDiaBoleto(p.pagamento.diasBoleto, d),
                                  );
                                }}
                              />
                              {d} dias
                            </label>
                          ))}
                        </div>
                        <div className="mt-4 flex flex-wrap items-end gap-2">
                          <label className="grid gap-1 text-xs">
                            Outro prazo (dias)
                            <Input
                              aria-label="Outro prazo do boleto (dias)"
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={DIA_BOLETO_MAXIMO}
                              step={1}
                              className="w-28"
                              value={prazoLivre}
                              onChange={(e) => setPrazoLivre(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key !== "Enter") return;
                                e.preventDefault();
                                adicionarPrazoLivre();
                              }}
                            />
                          </label>
                          <Button type="button" variant="outline" onClick={adicionarPrazoLivre}>
                            <Plus />
                            Adicionar prazo
                          </Button>
                        </div>
                        <ul
                          aria-label="Vencimentos do boleto"
                          className="mt-3 flex flex-wrap gap-2"
                        >
                          {p.pagamento.diasBoleto.map((d) => (
                            <li
                              key={d}
                              className="flex items-center gap-1 rounded-full border border-border bg-accent py-1 pl-3 pr-1 text-sm"
                            >
                              {d} {d === "1" ? "dia" : "dias"}
                              <button
                                type="button"
                                aria-label={`Remover vencimento de ${d} ${d === "1" ? "dia" : "dias"}`}
                                title={
                                  p.pagamento.diasBoleto.length === 1
                                    ? "Mantenha ao menos um vencimento."
                                    : undefined
                                }
                                disabled={p.pagamento.diasBoleto.length === 1}
                                className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() =>
                                  alterarDiasBoleto(() =>
                                    removerDiaBoleto(p.pagamento.diasBoleto, d),
                                  )
                                }
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-4 max-w-xs">
                          <CampoNumero
                            label="Entrada via Pix ou cartão (R$)"
                            moeda
                            valor={p.pagamento.entrada ?? null}
                            onChange={(n) =>
                              alterar({ pagamento: { ...p.pagamento, entrada: n ? n : undefined } })
                            }
                          />
                          <p className="mt-1 text-xs text-muted-foreground">
                            Paga antes do faturamento; os boletos cobram só o saldo.
                          </p>
                        </div>
                        {resultado && (
                          <ul className="mt-4 space-y-2 text-sm">
                            {vencimentosBoleto(
                              resultado.aCobrar,
                              p.pagamento.diasBoleto,
                              p.pagamento.faturadoEm,
                            ).map((v) => (
                              <li key={v.dias}>
                                {v.dias} {v.dias === 1 ? "dia" : "dias"} · {dinheiro(v.valor)} ·{" "}
                                {v.vencimento ?? "Aguardando faturamento"}
                              </li>
                            ))}
                          </ul>
                        )}
                      </fieldset>
                    )}
                    {p.pagamento.forma === "cartao" && resultado && (
                      <div className="border-y border-border py-4 text-sm">
                        {p.pagamento.semJurosAte === undefined &&
                          p.pagamento.parcelas <= PARCELAS_SEM_JUROS && (
                            <p className="mb-2 flex flex-wrap items-center gap-2 text-amber-800 dark:text-amber-200">
                              Pedido registrado antes da regra sem juros: a taxa segue repassada ao
                              cliente.
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7"
                                onClick={() =>
                                  alterarPagamento({
                                    ...p,
                                    pagamento: { ...p.pagamento, semJurosAte: PARCELAS_SEM_JUROS },
                                  })
                                }
                              >
                                Aplicar 1x a {PARCELAS_SEM_JUROS}x sem juros
                              </Button>
                            </p>
                          )}
                        <p>Tarifa da operadora: {dinheiro(resultado.tarifa)}</p>
                        <p>
                          {resultado.semJuros
                            ? `${p.pagamento.parcelas}x sem juros · taxa absorvida pela MiMo`
                            : "Diferença absorvida sobre o frete"}
                          : {dinheiro(resultado.absorvido)}
                        </p>
                        <p className="mt-2">
                          Parcelas: {resultado.parcelas.map(dinheiro).join(" + ")}
                        </p>
                      </div>
                    )}
                    <section
                      aria-label="Dados para faturamento"
                      className="space-y-3 border-t border-border pt-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-lg">Dados para faturamento</h2>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void executar(async () => {
                              await navigator.clipboard.writeText(mensagemPedirDadosPedido(p));
                              setAviso("Mensagem pedindo os dados copiada.");
                            })
                          }
                        >
                          <Copy />
                          Copiar mensagem pedindo os dados
                        </Button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {CAMPOS_FATURAMENTO.map(({ campo, rotulo }) => (
                          <label key={campo} className="grid gap-1 text-xs">
                            {rotulo}
                            <Input
                              aria-label={rotulo}
                              value={p.faturamento[campo]}
                              maxLength={LIMITES_FATURAMENTO[campo]}
                              autoComplete="off"
                              spellCheck={campo === "razaoSocial"}
                              inputMode={
                                campo === "email"
                                  ? "email"
                                  : campo === "telefone"
                                    ? "tel"
                                    : undefined
                              }
                              onChange={(e) => alterarFaturamento(campo, e.target.value)}
                              onBlur={(e) => {
                                // Espaços internos ficam durante a digitação; as pontas saem ao sair do campo.
                                const valor = e.target.value.trim();
                                if (valor !== p.faturamento[campo])
                                  alterarFaturamento(campo, valor);
                              }}
                            />
                          </label>
                        ))}
                      </div>
                    </section>
                  </fieldset>
                  <PoliticaCreditoPedido
                    contexto={contexto}
                    atual={atual}
                    pedido={p}
                    credito={credito}
                    igual={salvoIgual}
                    editavel={editavel}
                    ocupado={ocupado}
                    executar={executar}
                    onSaved={onSaved}
                    aplicarDescontoPix={() => alterarPagamento(aplicarDescontoPix(p))}
                  />
                  {atual && (
                    <section className="space-y-3 border-t border-border pt-5">
                      <h2 className="text-lg">Recebimentos registrados</h2>
                      <ComprovantesPix pedidoId={id} gestao={ehGestao(contexto.papel)} />
                      <ul className="text-sm">
                        {atual.recebimentos.map(
                          (r, i) =>
                            r && (
                              <li key={i}>
                                {dinheiro(r.valor)} ·{" "}
                                {new Date(r.confirmadoEm).toLocaleString("pt-BR")}
                              </li>
                            ),
                        )}
                      </ul>
                      <CampoNumero
                        imediato
                        label="Recebimento a confirmar (R$)"
                        moeda
                        valor={valorRecebido}
                        onChange={setValorRecebido}
                      />
                      <Button
                        disabled={
                          !contexto.disponivel ||
                          !salvoIgual ||
                          ocupado ||
                          !valorRecebido ||
                          !podeConfirmarRecebimento(contexto.papel, atual.status)
                        }
                        onClick={() =>
                          void executar(async () => {
                            if (
                              !window.confirm("Confirmar que este valor foi efetivamente recebido?")
                            )
                              return;
                            await receber({
                              data: {
                                id,
                                versao: atual.versao,
                                operacao: crypto.randomUUID(),
                                valor: valorRecebido ?? 0,
                              },
                            });
                            onSaved();
                          })
                        }
                      >
                        <Check />
                        {p.pagamento.forma === "pix"
                          ? "Confirmar pagamento PIX"
                          : "Confirmar recebimento manual"}
                      </Button>
                      <p className="text-xs text-muted-foreground">
                        {atual.pix
                          ? "PIX confirmado e registrado."
                          : p.pagamento.forma === "pix"
                            ? "PIX integral não confirmado: faturamento e envio bloqueados."
                            : ""}
                        {!ehGestao(contexto.papel)
                          ? " Somente administradores e gestores podem confirmar recebimentos."
                          : ""}
                      </p>
                    </section>
                  )}
                </TabsContent>
                <TabsContent value="proposta" className="space-y-4 pt-4">
                  <p className="text-sm text-muted-foreground">
                    {salvoIgual
                      ? `Pedido #${atual?.numero} · versão ${atual?.versao}`
                      : "Prévia não salva — não representa uma versão registrada"}
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <Button
                      variant="outline"
                      onClick={() =>
                        void executar(async () => {
                          const blob = await gerarPdfProposta(dadosProposta);
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `proposta-mimo-${dadosProposta.numero}-v${dadosProposta.versao}.pdf`;
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                        })
                      }
                    >
                      <FileDown />
                      Gerar PDF
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() =>
                        void executar(async () => {
                          await navigator.clipboard.writeText(mensagemCliente);
                          setAviso("Mensagem copiada.");
                        })
                      }
                    >
                      <Copy />
                      Copiar mensagem
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!salvoIgual || !cliente?.telefone}
                      onClick={() => {
                        window.open(
                          linkWhatsApp(cliente?.telefone ?? "", mensagemCliente),
                          "_blank",
                          "noopener,noreferrer",
                        );
                      }}
                    >
                      <MessageCircle />
                      Abrir WhatsApp
                    </Button>
                  </div>
                  <Textarea
                    aria-label="Mensagem para o cliente (editável)"
                    rows={16}
                    value={mensagemCliente}
                    onChange={(e) => setMensagemEditada({ pedidoId: id, texto: e.target.value })}
                  />
                  {mensagemCliente !== mensagemGerada && (
                    <Button variant="ghost" size="sm" onClick={() => setMensagemEditada(null)}>
                      Restaurar texto gerado
                    </Button>
                  )}
                  <PropostasPedido
                    atual={atual}
                    contexto={contexto}
                    igual={salvoIgual}
                    executar={executar}
                  />
                </TabsContent>
                <TabsContent value="historico" className="pt-4">
                  <HistoricoPedido
                    atual={atual}
                    contexto={contexto}
                    executar={executar}
                    onSaved={onSaved}
                  />
                </TabsContent>
              </Tabs>
              {!verObservacoes && !p.observacoes ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  disabled={!editavel}
                  onClick={() => setVerObservacoes(true)}
                >
                  <StickyNote />
                  Adicionar observação
                </Button>
              ) : (
                <label className="grid gap-2 text-sm">
                  Observações comerciais
                  <Textarea
                    autoFocus={verObservacoes && !p.observacoes}
                    disabled={!editavel}
                    aria-label="Observações comerciais"
                    value={p.observacoes}
                    maxLength={10000}
                    onChange={(e) => alterar({ observacoes: e.target.value })}
                  />
                </label>
              )}
            </div>
            <aside
              aria-label="Resumo do pedido"
              className="border-y border-border bg-card px-4 py-5 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-2rem)] xl:overflow-y-auto xl:rounded-lg xl:border xl:py-4"
            >
              <h2 className="mb-3 hidden text-sm font-semibold uppercase tracking-wide text-muted-foreground xl:block">
                Resumo
              </h2>
              <dl
                aria-label="Volume do pedido"
                className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 border-b border-border pb-4 text-sm sm:grid-cols-4 xl:grid-cols-1"
              >
                <div className="flex justify-between gap-2 xl:block">
                  <dt className="text-xs text-muted-foreground">Produtos</dt>
                  <dd className="font-medium tabular-nums">
                    {itensVendidos.length} {itensVendidos.length === 1 ? "item" : "itens"} ·{" "}
                    {unidadesPedido} un.
                  </dd>
                </div>
                <div className="flex justify-between gap-2 xl:block">
                  <dt className="text-xs text-muted-foreground">Caixas</dt>
                  <dd className="font-medium tabular-nums">{textoCaixasPedido || "—"}</dd>
                </div>
                <div className="flex justify-between gap-2 xl:block">
                  <dt className="text-xs text-muted-foreground">Peso dos produtos</dt>
                  <dd className="font-medium tabular-nums">
                    {pesoKg > 0
                      ? `${pesoKg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg`
                      : "—"}
                  </dd>
                </div>
              </dl>
              <section aria-label="Resumo financeiro">
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 xl:grid-cols-1 xl:gap-2">
                  <div className="xl:flex xl:items-baseline xl:justify-between">
                    <p className="text-xs text-muted-foreground">Produtos líquidos</p>
                    <strong>{dinheiro(resultado?.produtos ?? 0)}</strong>
                  </div>
                  <div className="xl:flex xl:items-baseline xl:justify-between">
                    <p className="text-xs text-muted-foreground">Descontos</p>
                    <strong>{dinheiro(resultado?.descontos ?? 0)}</strong>
                    {p.suframa && (
                      <p className="text-xs text-muted-foreground">
                        SUFRAMA: {dinheiro(resultado?.descontoSuframa ?? 0)}
                      </p>
                    )}
                  </div>
                  <div className="xl:flex xl:items-baseline xl:justify-between">
                    <p className="text-xs text-muted-foreground">Frete ao cliente</p>
                    <strong>{dinheiro(resultado?.freteCliente ?? 0)}</strong>
                  </div>
                  <div className="xl:mt-1 xl:flex xl:items-baseline xl:justify-between xl:border-t xl:border-border xl:pt-3">
                    <p className="text-xs text-muted-foreground">Total cobrado</p>
                    <strong className="text-xl text-primary">
                      {resultado ? dinheiro(resultado.total) : "Valor inválido"}
                    </strong>
                  </div>
                </div>
                {resultado && resultado.freteAntecipado > 0 && (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Frete de {dinheiro(resultado.freteAntecipado)} pago antecipado via PIX. A cobrar
                    no {p.pagamento.forma === "cartao" ? "cartão" : "boleto"}:{" "}
                    <strong className="text-foreground">{dinheiro(resultado.aCobrar)}</strong>
                  </p>
                )}
              </section>
              {pendencias.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                  <p className="flex items-center gap-2 font-medium">
                    <AlertTriangle aria-hidden="true" className="size-4" />
                    Falta para concluir o pedido
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-6">
                    {pendencias.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Button
                className="mt-4 hidden w-full xl:flex"
                variant={onEnviarNoChat ? "outline" : "default"}
                aria-label="Salvar pelo resumo"
                disabled={naoPodeSalvar}
                onClick={salvarPedido}
              >
                <Save />
                {ocupado ? "Salvando…" : "Salvar pedido"}
              </Button>
              {onEnviarNoChat && (
                <Button
                  className="mt-2 hidden w-full xl:flex"
                  aria-label="Enviar proposta no chat pelo resumo"
                  disabled={naoPodeEnviar}
                  onClick={enviarNoChat}
                >
                  <Send />
                  Enviar proposta no chat
                </Button>
              )}
            </aside>
          </div>
          {aviso && (
            <p
              role="status"
              className="flex items-center gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 duration-150 animate-in fade-in-0 motion-reduce:animate-none dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100"
            >
              <CheckCircle2 aria-hidden="true" className="size-4" />
              {aviso}
            </p>
          )}
          {erro && (
            <p role="alert" className="rounded-md border border-border bg-accent p-3 text-sm">
              {erro}
            </p>
          )}
          {novoLead && contexto.disponivel && (
            <MimoLeadEditor
              lead={null}
              usuarioId={contexto.usuarioId}
              vendedor={contexto.papel === "vendedor"}
              podeEditar
              membros={{ [contexto.usuarioId]: "Você" }}
              onClose={() => setNovoLead(false)}
              onSaved={() => {
                setNovoLead(false);
                refresh();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
