import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, MessageSquareReply, UserRound } from "lucide-react";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { MimoAviso, MimoSelo, mimoCartao } from "./mimo-ui";
import { cn } from "@/lib/utils";
import {
  assumirConversaRedesMimo,
  autorizarConversaRedesMimo,
  configurarRedesMimo,
  painelRedesMimo,
  responderConversaRedesMimo,
} from "@/lib/mimo-redes-agente.functions";
import {
  ESPERA_PESSOA_REDES,
  haQuanto,
  mensagemComprasRedes,
  type ConversaPainelRedes,
} from "@/lib/mimo-redes-agente";

const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Sao_Paulo",
  });
const telefone = (t: string) => `+${t}`;
const ESTADO: Record<
  ConversaPainelRedes["estado"],
  { rotulo: string; tom: "ativo" | "atencao" | "neutro" }
> = {
  agente: { rotulo: "Agente respondendo", tom: "ativo" },
  equipe: { rotulo: "Com a equipe", tom: "atencao" },
  encerrada: { rotulo: "Encerrada", tom: "neutro" },
};
/** Para quem vai a mensagem: a loja ou o contato de compras que ela indicou. */
const destino = (c: ConversaPainelRedes, para: "loja" | "compras") =>
  para === "compras" ? c.contatoCompras?.nome || "o contato de compras" : c.loja;
const QUEM: Record<string, string> = { recebida: "Loja", enviada: "Agente", equipe: "Equipe" };

/**
 * Respostas das lojas às campanhas: o agente das redes responde pelo chip, anota o contato de
 * compras e passa para a equipe. Aqui a equipe vê o que pede ação e assume ou devolve a conversa.
 */
export function MimoRedesRespostas() {
  const painel = useServerFn(painelRedesMimo),
    configurar = useServerFn(configurarRedesMimo),
    assumir = useServerFn(assumirConversaRedesMimo),
    autorizar = useServerFn(autorizarConversaRedesMimo),
    responder = useServerFn(responderConversaRedesMimo);
  const q = useQuery({
    queryKey: ["mimo-redes-respostas"],
    queryFn: () => painel(),
    retry: false,
    refetchInterval: 30_000,
  });
  const [ocupado, setOcupado] = useState(""),
    [erro, setErro] = useState(""),
    [aberta, setAberta] = useState<{ id: string; para: "loja" | "compras" } | null>(null),
    [texto, setTexto] = useState(""),
    [enviada, setEnviada] = useState("");

  async function executar(chave: string, acao: () => Promise<unknown>) {
    setOcupado(chave);
    setErro("");
    setEnviada("");
    try {
      await acao();
      await q.refetch();
      return true;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar.");
      return false;
    } finally {
      setOcupado("");
    }
  }

  function abrir(c: ConversaPainelRedes, para: "loja" | "compras") {
    setAberta({ id: c.id, para });
    setTexto(
      para === "compras"
        ? mensagemComprasRedes({ nome: c.contatoCompras?.nome ?? "", loja: c.loja, rede: c.rede })
        : "",
    );
    setEnviada("");
  }

  if (q.isLoading) return null;
  if (q.error) return null;
  const d = q.data;
  if (!d) return null;
  if (!d.disponivel)
    return (
      <section className={cn(mimoCartao, "space-y-2")} aria-label="Respostas das lojas">
        <h2 className="font-display text-lg">Respostas das lojas</h2>
        <MimoAviso tom="neutro">{d.motivo}</MimoAviso>
      </section>
    );
  // Quem espera a equipe vem primeiro, da espera mais longa para a mais curta.
  const esperando = d.conversas
    .filter((c) => c.esperaDesde)
    .sort((a, b) => a.esperaDesde!.localeCompare(b.esperaDesde!));
  const pendentes = esperando.length;
  const conversas = [...esperando, ...d.conversas.filter((c) => !c.esperaDesde)];

  return (
    <section className={cn(mimoCartao, "space-y-4")} aria-label="Respostas das lojas">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="font-display text-lg">Respostas das lojas</h2>
          <p className="text-sm text-muted-foreground">
            O agente das redes responde pelo chip da campanha: descobre quem compra, anota o
            contato, manda o catálogo e passa para a equipe quando o assunto é preço, pedido ou
            condição. Segunda a sábado, das 8h às 20h.
          </p>
        </div>
        <span className="flex items-center gap-2">
          <MimoSelo tom={d.ativo ? "ativo" : "neutro"}>
            {d.ativo ? "Agente ligado" : "Agente desligado"}
          </MimoSelo>
          {d.podeConfigurar && (
            <Button
              size="sm"
              variant="outline"
              disabled={!!ocupado}
              onClick={() => void executar("cfg", () => configurar({ data: { ativo: !d.ativo } }))}
            >
              {d.ativo ? "Desligar" : "Ligar"}
            </Button>
          )}
        </span>
      </div>

      {erro && <MimoAviso tom="erro">{erro}</MimoAviso>}
      {pendentes > 0 && (
        <MimoAviso tom="atencao">
          {pendentes === 1 ? "1 loja espera" : `${pendentes} lojas esperam`} a equipe comercial, a
          mais antiga {haQuanto(esperando[0].esperaDesde!)}. Responda pelo chip aqui mesmo ou chame
          o contato de compras.
        </MimoAviso>
      )}
      {d.conversas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma loja respondeu ainda.</p>
      ) : (
        <ul className="divide-y divide-border">
          {conversas.map((c) => (
            <li key={c.id} className="space-y-2 py-3" aria-label={c.loja}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {c.loja}
                    {c.rede && <span className="text-muted-foreground"> · {c.rede}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {telefone(c.telefone)} · {c.respostas}{" "}
                    {c.respostas === 1 ? "resposta do agente" : "respostas do agente"} ·{" "}
                    {quando(c.atualizada)}
                  </p>
                </div>
                <span className="flex flex-wrap items-center gap-2">
                  {c.esperaDesde && (
                    <MimoSelo tom="erro">Esperando {haQuanto(c.esperaDesde)}</MimoSelo>
                  )}
                  {c.tipo === "automatica" && <MimoSelo>Só resposta automática</MimoSelo>}
                  {c.tipo === "autorizou" && <MimoSelo tom="ativo">Autorizou receber</MimoSelo>}
                  <MimoSelo tom={ESTADO[c.estado].tom}>{ESTADO[c.estado].rotulo}</MimoSelo>
                  {c.estado === "agente" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!ocupado}
                      aria-label={`Assumir conversa de ${c.loja}`}
                      onClick={() =>
                        void executar(c.id, () => assumir({ data: { id: c.id, para: "equipe" } }))
                      }
                    >
                      <UserRound aria-hidden="true" />
                      Assumir
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!ocupado}
                      aria-label={`Devolver ao agente a conversa de ${c.loja}`}
                      onClick={() =>
                        void executar(c.id, () => assumir({ data: { id: c.id, para: "agente" } }))
                      }
                    >
                      <Bot aria-hidden="true" />
                      Devolver ao agente
                    </Button>
                  )}
                </span>
              </div>
              {c.contatoCompras && (
                <p className="text-sm">
                  <span className="font-medium">Contato de compras:</span>{" "}
                  {c.contatoCompras.nome || "sem nome"} ({telefone(c.contatoCompras.telefone)})
                </p>
              )}
              {c.motivo && (c.estado !== "agente" || c.motivo === ESPERA_PESSOA_REDES) && (
                <p className="text-sm text-muted-foreground">{c.motivo}</p>
              )}
              {c.ultima && (
                <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm">
                  <span className="font-medium">{QUEM[c.ultima.direcao] ?? "Mensagem"}:</span>{" "}
                  {c.ultima.texto}
                </p>
              )}
              {enviada === c.id && <MimoAviso tom="ativo">Mensagem enviada pelo chip.</MimoAviso>}
              {aberta?.id === c.id ? (
                <form
                  className="space-y-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const t = texto.trim();
                    if (!t) return;
                    const para = aberta.para;
                    void executar(c.id, async () => {
                      await responder({ data: { id: c.id, texto: t, para } });
                      setAberta(null);
                      setTexto("");
                    }).then((ok) => ok && setEnviada(c.id));
                  }}
                >
                  <Textarea
                    aria-label={`Mensagem para ${destino(c, aberta.para)}`}
                    value={texto}
                    maxLength={1000}
                    rows={3}
                    placeholder={`Mensagem para ${destino(c, aberta.para)}, pelo chip da campanha`}
                    onChange={(e) => setTexto(e.target.value)}
                  />
                  <span className="flex gap-2">
                    <Button size="sm" type="submit" disabled={!!ocupado || !texto.trim()}>
                      {ocupado === c.id ? "Enviando…" : "Enviar pelo chip"}
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      variant="ghost"
                      disabled={!!ocupado}
                      onClick={() => {
                        setAberta(null);
                        setTexto("");
                      }}
                    >
                      Cancelar
                    </Button>
                  </span>
                </form>
              ) : (
                <span className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!ocupado}
                    aria-label={`Responder ${c.loja} pelo chip`}
                    onClick={() => abrir(c, "loja")}
                  >
                    <MessageSquareReply aria-hidden="true" />
                    Responder pelo chip
                  </Button>
                  {c.contatoCompras && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!ocupado}
                      aria-label={`Chamar ${destino(c, "compras")} pelo chip`}
                      onClick={() => abrir(c, "compras")}
                    >
                      <UserRound aria-hidden="true" />
                      Chamar {destino(c, "compras")}
                    </Button>
                  )}
                  {d.podeAutorizar && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!!ocupado}
                      aria-label={`${c.tipo === "autorizou" ? "Desfazer autorização" : "Marcar que autorizou receber"}: ${c.loja}`}
                      onClick={() =>
                        void executar(c.id, () =>
                          autorizar({ data: { id: c.id, autorizou: c.tipo !== "autorizou" } }),
                        )
                      }
                    >
                      {c.tipo === "autorizou"
                        ? "Desfazer autorização"
                        : "Marcar que autorizou receber"}
                    </Button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
