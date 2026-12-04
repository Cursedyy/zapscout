import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { conversoesMetaMimo, enviarConversoesMetaMimo } from "@/lib/mimo-meta-ads.functions";
import { ROTULO_EVENTO_META } from "@/lib/mimo-meta-conversoes";
import { cn } from "@/lib/utils";
import { MimoAviso, MimoSelo, mimoCartao } from "./mimo-ui";

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const MENSAGEM: Record<string, string> = {
  falta_migracao: "Falta aplicar a atualização do banco (mimo-meta-conversoes.sql).",
  nao_configurado: "Fila montada, mas o envio ao Meta ainda não está configurado.",
  erro_fila: "Não foi possível montar a fila agora. Tente de novo em alguns minutos.",
  sem_empresa: "Empresa MiMo não encontrada.",
};

/** Funil do painel enviado ao Meta (Conversions API do WhatsApp), últimos 7 dias. */
export function MimoMetaConversoes() {
  const client = useQueryClient();
  const consultar = useServerFn(conversoesMetaMimo);
  const enviar = useServerFn(enviarConversoesMetaMimo);
  const { data, error } = useQuery({
    queryKey: ["mimo-meta-conversoes"],
    queryFn: () => consultar(),
    retry: false,
  });
  const mut = useMutation({
    mutationFn: () => enviar(),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["mimo-meta-conversoes"] }),
  });
  if (error || !data) return null;

  const enviados = data.eventos.reduce((s, e) => s + e.enviados, 0);
  return (
    <section
      className={cn(mimoCartao, "space-y-3 text-sm")}
      aria-labelledby="mimo-meta-conversoes-titulo"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 id="mimo-meta-conversoes-titulo" className="font-semibold">
            Vendas e conversões enviadas ao Meta
          </h2>
          <p className="text-muted-foreground">
            Conversa, lead qualificado, pedido confirmado, faturado e cancelado dos leads do
            WhatsApp voltam para o Meta, para as campanhas aprenderem quem compra. Últimos 7 dias
            (limite do Meta).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MimoSelo tom={data.configurada ? "ativo" : "atencao"}>
            {data.configurada
              ? data.modoTeste
                ? "Envio em modo teste"
                : "Envio ligado"
              : "Envio não configurado"}
          </MimoSelo>
          {!data.faltaMigracao && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => mut.mutate()}
              disabled={mut.isPending}
            >
              {mut.isPending ? (
                <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />
              ) : (
                <Send aria-hidden="true" />
              )}
              {mut.isPending ? "Enviando" : "Enviar agora"}
            </Button>
          )}
        </div>
      </div>

      {data.faltaMigracao && <MimoAviso tom="erro">{MENSAGEM.falta_migracao}</MimoAviso>}
      {!data.configurada && !data.faltaMigracao && (
        <MimoAviso>
          Para ligar o envio, cadastre nos segredos do servidor: MIMO_META_DATASET_ID,
          MIMO_META_WABA_ID, MIMO_META_PAGE_ID e MIMO_META_CAPI_TOKEN (token com permissão
          whatsapp_business_manage_events).
        </MimoAviso>
      )}
      {data.configurada && !data.numeroDosAnuncios && (
        <MimoAviso>
          Sem MIMO_META_WHATSAPP_NUMERO, entram leads de todos os números conectados, não só o dos
          anúncios.
        </MimoAviso>
      )}

      {!data.faltaMigracao && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-3 font-medium">Etapa</th>
                <th className="py-1 pr-3 text-right font-medium">Na fila</th>
                <th className="py-1 pr-3 text-right font-medium">Enviados</th>
                <th className="py-1 pr-3 text-right font-medium">Aguardando</th>
                <th className="py-1 pr-3 text-right font-medium">Com erro</th>
                <th className="py-1 text-right font-medium">Valor enviado</th>
              </tr>
            </thead>
            <tbody>
              {data.eventos.map((e) => (
                <tr key={e.evento} className="border-t">
                  <td className="py-1 pr-3">{ROTULO_EVENTO_META[e.evento]}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{e.total}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{e.enviados}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{e.pendentes}</td>
                  <td className="py-1 pr-3 text-right tabular-nums">{e.erros}</td>
                  <td className="py-1 text-right tabular-nums">
                    {e.evento === "LeadSubmitted" || e.evento === "QualifiedLead"
                      ? "—"
                      : brl(e.valorEnviado)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!data.faltaMigracao && (
        <p className="text-muted-foreground">
          {data.comClique} evento(s) com o código do clique no anúncio; os outros o Meta casa pelo
          telefone.
          {data.ultimoEnvio &&
            ` Último envio: ${new Date(data.ultimoEnvio).toLocaleString("pt-BR")}.`}
          {enviados === 0 && data.configurada && " Nenhum evento enviado ainda."}
        </p>
      )}
      {data.erros.length > 0 && (
        <MimoAviso tom="erro">Resposta de erro do Meta: {data.erros.join(" · ")}</MimoAviso>
      )}
      {mut.error && (
        <MimoAviso tom="erro" role="alert">
          {mut.error.message}
        </MimoAviso>
      )}
      {mut.data && (
        <p role="status" className="text-muted-foreground">
          {mut.data.situacao === "ok"
            ? `${mut.data.novas} novo(s) na fila · ${mut.data.enviadas} enviado(s) · ${mut.data.falhas} com erro.`
            : (MENSAGEM[mut.data.situacao] ?? "Envio indisponível.")}
        </p>
      )}
    </section>
  );
}
