import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Plus, RefreshCw, Send } from "lucide-react";
import { Button } from "./ui/button";
import { MimoAviso, MimoSelo, mimoCartao } from "./mimo-ui";
import { cn } from "@/lib/utils";
import {
  confirmarNumeroAuxiliarMimo,
  consultarAuxiliarMimo,
  criarAuxiliarMimo,
  painelNumerosMimo,
  parearAuxiliarMimo,
  renovarEspacoMimo,
} from "@/lib/mimo-comercial-v2.functions";
import {
  MAX_CHIPS_DISPARO,
  numerosDisparo,
  proximoEspacoDisparo,
  type VinculoPainel,
} from "@/lib/mimo-numeros-disparo";
import { MimoAquecimentoChips } from "./mimo-aquecimento-chips";
import { mesmoTelefoneBr } from "@/lib/mimo-aquecimento";
import { statusChipsCentralMimo } from "@/lib/mimo-central-disparos.functions";
import { CHAVE_STATUS_CHIPS, ROTULO_STATUS } from "./mimo-central-disparos";
import { useReconectarChip } from "./mimo-reconectar-chip";

type Conexao =
  /** esperado: reconexão de um chip que já existe (o mesmo número tem de ler o QR). */
  | { etapa: "qr"; id: string; qr: string | null; esperado?: string }
  | { etapa: "confirmar"; id: string; numero: string; desafio: string }
  | { etapa: "pronto"; numero: string; reconexao?: "reconectado" | "ja_conectado" };

const ETAPAS = ["Ler o QR Code no celular do chip", "Confirmar o número", "Pronto para disparar"];
const ETAPAS_RECONEXAO = ["Ler o QR Code no celular do chip", "Conferir o número", "Reconectado"];
const outroNumero = (lido: string, chip: string) =>
  `O QR Code foi lido por +${lido}, que não é o chip +${chip}. Desconecte esse aparelho em Aparelhos conectados e leia o código com o celular do chip.`;

/**
 * Números de disparo da prospecção em massa (Carteira). Cada chip vira uma conexão comercial
 * adicional com finalidade "entrada": as respostas entram como lead, e o chip nunca é o número
 * do agente nem o de vendedor. Só o administrador conecta (o banco confere o papel).
 */
export function MimoNumerosDisparo({ administrador }: { administrador: boolean }) {
  const painel = useServerFn(painelNumerosMimo),
    consultar = useServerFn(consultarAuxiliarMimo),
    parear = useServerFn(parearAuxiliarMimo),
    criar = useServerFn(criarAuxiliarMimo),
    confirmar = useServerFn(confirmarNumeroAuxiliarMimo),
    renovar = useServerFn(renovarEspacoMimo),
    statusFn = useServerFn(statusChipsCentralMimo);
  const { pedido, atendido } = useReconectarChip();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["mimo-comercial-numeros"],
    queryFn: () => painel(),
    retry: false,
  });
  // Status ao vivo na UAZAPI: vínculo ativo não quer dizer WhatsApp conectado.
  const status = useQuery({
    queryKey: CHAVE_STATUS_CHIPS,
    queryFn: () => statusFn(),
    retry: false,
    refetchInterval: 120_000,
  });
  const [conexao, setConexao] = useState<Conexao | null>(null),
    [ciente, setCiente] = useState(false),
    [ocupado, setOcupado] = useState(false),
    [erro, setErro] = useState("");
  const trava = useRef(false);

  async function executar(fn: () => Promise<void>) {
    if (trava.current) return;
    trava.current = true;
    setOcupado(true);
    setErro("");
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir.");
    } finally {
      trava.current = false;
      setOcupado(false);
    }
  }

  // Enquanto o QR está na tela, confere a cada 4 s se o chip já conectou (e renova o QR).
  const id = conexao?.etapa === "qr" ? conexao.id : null;
  const esperado = conexao?.etapa === "qr" ? conexao.esperado : undefined;
  useEffect(() => {
    if (!id) return;
    let vivo = true;
    const t = setInterval(() => {
      consultar({ data: { id, finalidade: "entrada" } })
        .then((r) => {
          if (!vivo) return;
          if (r.numero && esperado) {
            // Reconexão: o vínculo já existe; basta o mesmo número voltar a ler o QR.
            if (mesmoTelefoneBr(r.numero, esperado)) {
              setErro("");
              setConexao({ etapa: "pronto", numero: r.numero, reconexao: "reconectado" });
              void qc.invalidateQueries({ queryKey: ["mimo-comercial-numeros"] });
              void qc.invalidateQueries({ queryKey: CHAVE_STATUS_CHIPS });
            } else setErro(outroNumero(r.numero, esperado));
          } else if (r.numero && r.desafio)
            setConexao({ etapa: "confirmar", id, numero: r.numero, desafio: r.desafio });
          else if (r.qrcode) setConexao({ etapa: "qr", id, qr: r.qrcode, esperado });
        })
        .catch(() => undefined);
    }, 4000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [id, esperado, consultar, qc]);

  const dados = q.data?.disponivel ? q.data : null;
  const chips = dados ? numerosDisparo(dados.vinculos) : [];
  const proximo = dados ? proximoEspacoDisparo(dados.instancias, dados.vinculos) : null;
  const passo = !conexao ? -1 : conexao.etapa === "qr" ? 0 : conexao.etapa === "confirmar" ? 1 : 2;
  const reconectando =
    (conexao?.etapa === "qr" && !!conexao.esperado) ||
    (conexao?.etapa === "pronto" && !!conexao.reconexao);

  /** Confere o chip na hora; se caiu, mostra o QR do mesmo espaço (sem criar outro). */
  function reconectar(chip: VinculoPainel) {
    const alvo = chip.instancia_id;
    if (!alvo) return;
    void executar(async () => {
      const vivo = await consultar({ data: { id: alvo, finalidade: "entrada" } });
      if (vivo.numero) {
        if (!mesmoTelefoneBr(vivo.numero, chip.numero_comercial))
          throw Error(outroNumero(vivo.numero, chip.numero_comercial));
        setConexao({ etapa: "pronto", numero: vivo.numero, reconexao: "ja_conectado" });
        void qc.invalidateQueries({ queryKey: CHAVE_STATUS_CHIPS });
        return;
      }
      const r = await parear({ data: { id: alvo, finalidade: "entrada" } });
      setConexao({ etapa: "qr", id: alvo, qr: r.qrcode, esperado: chip.numero_comercial });
    });
  }

  // Pedido vindo do botão Reconectar da aba Chips: começa sozinho, uma vez só.
  const chipPedido = pedido ? chips.find((v) => v.id === pedido) : undefined;
  useEffect(() => {
    if (!pedido || !dados) return;
    atendido();
    if (administrador && chipPedido) reconectar(chipPedido);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só o pedido e a chegada dos dados disparam
  }, [pedido, !!dados]);

  function selo(v: VinculoPainel) {
    if (!v.ativo) return <MimoSelo tom="neutro">Pausado</MimoSelo>;
    if (status.isPending) return <MimoSelo tom="neutro">Consultando…</MimoSelo>;
    const r = ROTULO_STATUS[status.data?.[v.id]?.status ?? "desconhecido"];
    return <MimoSelo tom={r.tom}>{r.texto}</MimoSelo>;
  }

  function iniciar() {
    if (!proximo || proximo.tipo === "esgotado") return;
    void executar(async () => {
      setCiente(false);
      // Espaço já existente passa pela recuperação: se a conexão sumiu na UAZAPI, nasce outra no lugar.
      const alvo =
        proximo.tipo === "usar"
          ? (await renovar({ data: { id: proximo.id } })).id
          : (await criar({ data: { slot: proximo.espaco } })).id;
      const vivo = await consultar({ data: { id: alvo, finalidade: "entrada" } });
      if (vivo.numero && vivo.desafio) {
        setConexao({ etapa: "confirmar", id: alvo, numero: vivo.numero, desafio: vivo.desafio });
        return;
      }
      const r = await parear({ data: { id: alvo, finalidade: "entrada" } });
      setConexao({ etapa: "qr", id: alvo, qr: r.qrcode });
      await q.refetch();
    });
  }

  return (
    <section
      id="numeros-disparo"
      className={cn(mimoCartao, "scroll-mt-4 space-y-4")}
      aria-labelledby="numeros-disparo-titulo"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 id="numeros-disparo-titulo" className="flex items-center gap-2 text-lg">
            <Send aria-hidden="true" className="size-4 text-primary" />
            Números de disparo
          </h2>
          <p className="text-sm text-muted-foreground">
            Chips usados pela Prospecção em massa da Carteira. Use chips só para isso: nunca o
            número da IA nem o WhatsApp de um vendedor. Quem responder entra como lead no painel.
          </p>
        </div>
        {administrador && !conexao && proximo && proximo.tipo !== "esgotado" && (
          <Button disabled={ocupado || q.isPending} onClick={iniciar}>
            <Plus aria-hidden="true" />
            Conectar número de disparo
          </Button>
        )}
      </div>

      {q.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          Consultando números de disparo…
        </p>
      ) : q.isError ? (
        <MimoAviso tom="erro" role="alert">
          Não foi possível consultar os números de disparo.{" "}
          <button
            type="button"
            className="underline underline-offset-4"
            onClick={() => void q.refetch()}
          >
            Tentar novamente
          </button>
        </MimoAviso>
      ) : !dados ? (
        <MimoAviso tom="atencao">
          {q.data && !q.data.disponivel ? q.data.motivo : "Configuração pendente."}
        </MimoAviso>
      ) : (
        <>
          {chips.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
              Nenhum chip de disparo conectado ainda.
            </p>
          ) : (
            <ul className="space-y-2">
              {chips.map((v, i) => (
                <li
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-4 py-3"
                >
                  <span className="font-medium tabular-nums">
                    Chip {i + 1} · +{v.numero_comercial}
                  </span>
                  <span className="flex items-center gap-2">
                    {selo(v)}
                    {administrador && !conexao && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={ocupado}
                        aria-label={`Reconectar chip ${i + 1}`}
                        onClick={() => reconectar(v)}
                      >
                        <RefreshCw aria-hidden="true" />
                        Reconectar
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {chips.length > 0 && <MimoAquecimentoChips administrador={administrador} chips={chips} />}

          {!administrador && (
            <p className="text-sm text-muted-foreground">
              Só o administrador conecta números de disparo.
            </p>
          )}
          {administrador && proximo?.tipo === "esgotado" && !conexao && (
            <MimoAviso tom="atencao">
              Os {MAX_CHIPS_DISPARO} espaços de conexão adicional já têm número ativo. Pause um
              número que não usa mais para liberar espaço.
            </MimoAviso>
          )}

          {conexao && (
            <div className="space-y-4 rounded-xl border border-border p-4">
              <ol aria-label="Etapas da conexão do chip" className="grid gap-2 sm:grid-cols-3">
                {(reconectando ? ETAPAS_RECONEXAO : ETAPAS).map((nome, i) => (
                  <li
                    key={nome}
                    aria-current={i === passo ? "step" : undefined}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2 text-sm",
                      i < passo && "border-success/30 bg-success/10",
                      i === passo && "border-primary",
                      i > passo && "text-muted-foreground",
                    )}
                  >
                    {i < passo ? (
                      <Check aria-hidden="true" className="size-4 text-success" />
                    ) : (
                      <span className="tabular-nums">{i + 1}</span>
                    )}
                    {nome}
                  </li>
                ))}
              </ol>

              {conexao.etapa === "qr" && (
                <div className="space-y-2">
                  <p className="text-sm">
                    No celular do chip, abra o WhatsApp &gt; Aparelhos conectados &gt; Conectar um
                    aparelho e leia o código. Esta tela avança sozinha quando o chip conectar.
                  </p>
                  {conexao.qr ? (
                    <img
                      src={conexao.qr}
                      alt="QR Code do chip de disparo"
                      className="size-56 rounded-lg border bg-card object-contain p-2"
                    />
                  ) : (
                    <p role="status" className="text-sm text-muted-foreground">
                      Gerando o QR Code…
                    </p>
                  )}
                </div>
              )}

              {conexao.etapa === "confirmar" && (
                <div className="space-y-3">
                  <p className="text-sm">
                    Chip conectado: <strong className="tabular-nums">+{conexao.numero}</strong>
                  </p>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={ciente}
                      disabled={ocupado}
                      onChange={(e) => setCiente(e.target.checked)}
                    />
                    Confirmo que +{conexao.numero} é um chip só de disparo: não é o número da IA nem
                    o WhatsApp de um vendedor.
                  </label>
                  <Button
                    disabled={ocupado || !ciente}
                    onClick={() =>
                      void executar(async () => {
                        if (conexao.etapa !== "confirmar") return;
                        await confirmar({
                          data: {
                            id: conexao.id,
                            finalidade: "entrada",
                            numero: conexao.numero,
                            desafio: conexao.desafio,
                            confirmado: true,
                          },
                        });
                        setConexao({ etapa: "pronto", numero: conexao.numero });
                        void qc.invalidateQueries({ queryKey: CHAVE_STATUS_CHIPS });
                        await q.refetch();
                      })
                    }
                  >
                    Usar como número de disparo
                  </Button>
                </div>
              )}

              {conexao.etapa === "pronto" && conexao.reconexao && (
                <MimoAviso tom="ativo">
                  {conexao.reconexao === "ja_conectado"
                    ? `+${conexao.numero} está conectado e pronto para disparar.`
                    : `+${conexao.numero} foi reconectado.`}{" "}
                  Se alguma campanha dele pausou sozinha, clique em &quot;Iniciar envio&quot; de
                  novo na Carteira.{" "}
                  <a href="/mimo/carteira" className="font-medium underline underline-offset-4">
                    Abrir a Carteira
                  </a>
                </MimoAviso>
              )}

              {conexao.etapa === "pronto" && !conexao.reconexao && (
                <MimoAviso tom="ativo">
                  +{conexao.numero} está pronto. Ele já aparece em Carteira &gt; Prospecção em
                  massa, no passo &quot;Número que envia&quot;.{" "}
                  <a href="/mimo/carteira" className="font-medium underline underline-offset-4">
                    Abrir a Carteira
                  </a>
                </MimoAviso>
              )}

              <Button variant="outline" disabled={ocupado} onClick={() => setConexao(null)}>
                {conexao.etapa === "pronto" ? "Fechar" : "Cancelar"}
              </Button>
            </div>
          )}
        </>
      )}

      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}
    </section>
  );
}
