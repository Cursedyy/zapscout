import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  confirmarCfopMimo,
  consultarOmieMimo,
  prepararCfopMimo,
  statusOmieMimo,
} from "@/lib/mimo-omie.functions";
import { codigoOmieSchema, mudancasCfopSchema, type PreviaCfop } from "@/lib/mimo-omie";
import { cn } from "@/lib/utils";
import { MimoCabecalho, MimoAviso, mimoCartao } from "./mimo-ui";

type Consulta = Awaited<ReturnType<typeof consultarOmieMimo>>;
export function MimoOmiePage() {
  const statusFn = useServerFn(statusOmieMimo),
    consultar = useServerFn(consultarOmieMimo);
  const preparar = useServerFn(prepararCfopMimo),
    confirmar = useServerFn(confirmarCfopMimo);
  const status = useQuery({
    queryKey: ["mimo-omie-status"],
    queryFn: () => statusFn(),
    retry: false,
  });
  const [codigo, setCodigo] = useState("");
  const [pedido, setPedido] = useState<Consulta | null>(null);
  const [cfops, setCfops] = useState<Record<number, string>>({});
  const [previa, setPrevia] = useState<PreviaCfop | null>(null);
  const [aceite, setAceite] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  async function executar(fn: () => Promise<void>) {
    setOcupado(true);
    setErro("");
    setSucesso("");
    try {
      await fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
    } finally {
      setOcupado(false);
    }
  }
  return (
    <section className="mx-auto max-w-6xl space-y-6 p-4 md:p-8" aria-labelledby="omie-titulo">
      <MimoCabecalho
        id="omie-titulo"
        faixa="Pedidos e entregas"
        titulo="OMIE · Prévia de CFOP"
        icon={Receipt}
        descricao="Confira a troca de CFOP dos itens de um pedido. Informe somente códigos validados pela contabilidade."
      />
      {!status.isError && (
        <MimoAviso
          tom={status.isPending ? "neutro" : status.data?.disponivel ? "ativo" : "atencao"}
        >
          {status.isPending ? "Verificando configuração…" : status.data?.mensagem}
        </MimoAviso>
      )}
      {status.isError && (
        <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
          <p className="text-destructive">Não foi possível verificar o acesso à integração.</p>
          <Button variant="outline" onClick={() => void status.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}
      {status.data?.disponivel && (
        <>
          <div className={cn(mimoCartao, "space-y-3")}>
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setPedido(null);
                setPrevia(null);
                setCfops({});
                setAceite(false);
                void executar(async () => {
                  const id = codigoOmieSchema.safeParse(Number(codigo));
                  if (!id.success) throw Error("Informe o código interno numérico do pedido OMIE.");
                  setPedido(await consultar({ data: { pedidoId: id.data } }));
                });
              }}
            >
              <label className="grid min-w-0 flex-1 gap-1 text-sm sm:max-w-xs">
                Código interno do pedido OMIE
                <Input
                  value={codigo}
                  inputMode="numeric"
                  disabled={ocupado}
                  onChange={(e) => {
                    setCodigo(e.target.value);
                    setPedido(null);
                    setPrevia(null);
                    setAceite(false);
                    setSucesso("");
                  }}
                />
              </label>
              <Button disabled={ocupado || !codigo.trim()}>Consultar pedido</Button>
            </form>
            <p className="text-xs text-muted-foreground">
              Use o identificador interno da API OMIE, que pode ser diferente do número exibido no
              pedido.
            </p>
          </div>
          {pedido && (
            <div className={cn(mimoCartao, "space-y-4")}>
              <h2 className="text-lg">Pedido {pedido.numero || pedido.pedidoId}</h2>
              {!pedido.editavel && (
                <MimoAviso tom="atencao" role="alert">
                  Este pedido já foi faturado ou cancelado. A simulação está indisponível.
                </MimoAviso>
              )}
              <p className="text-sm text-muted-foreground">
                Preencha apenas os itens que deseja alterar. Os demais dados permanecem na cópia
                consultada.
              </p>
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="p-2 font-medium">
                        Item
                      </th>
                      <th scope="col" className="whitespace-nowrap p-2 font-medium">
                        CFOP atual
                      </th>
                      <th scope="col" className="whitespace-nowrap p-2 font-medium">
                        Novo CFOP
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pedido.itens.map((item) => (
                      <tr key={item.itemId} className="border-t border-border">
                        <td className="p-2">
                          {item.descricao} · {item.itemId}
                        </td>
                        <td className="p-2 tabular-nums">{item.cfop}</td>
                        <td className="p-2">
                          <Input
                            aria-label={`Novo CFOP do item ${item.itemId}`}
                            placeholder="Ex.: 5.102"
                            className="min-w-24"
                            value={cfops[item.itemId] ?? ""}
                            disabled={ocupado || !pedido.editavel}
                            onChange={(e) => {
                              setCfops({ ...cfops, [item.itemId]: e.target.value });
                              setPrevia(null);
                              setAceite(false);
                              setSucesso("");
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!pedido.itens.length && (
                <p className="text-sm text-muted-foreground">Nenhum item disponível.</p>
              )}
              <Button
                variant="outline"
                disabled={
                  ocupado || !pedido.editavel || !Object.values(cfops).some((v) => v.trim())
                }
                onClick={() => {
                  setPrevia(null);
                  setAceite(false);
                  void executar(async () => {
                    const mudancas = mudancasCfopSchema.safeParse(
                      Object.entries(cfops)
                        .filter(([, v]) => v.trim())
                        .map(([itemId, cfop]) => ({ itemId: Number(itemId), cfop })),
                    );
                    if (!mudancas.success)
                      throw Error("Informe quatro dígitos para cada CFOP selecionado.");
                    setPrevia(
                      await preparar({
                        data: {
                          pedidoId: pedido.pedidoId,
                          versao: pedido.versao,
                          mudancas: mudancas.data,
                        },
                      }),
                    );
                  });
                }}
              >
                Gerar prévia
              </Button>
            </div>
          )}
          {previa && (
            <section aria-label="Prévia da alteração" className={cn(mimoCartao, "space-y-3")}>
              <h2 className="text-lg">Confira antes de confirmar</h2>
              <ul className="space-y-1 rounded-xl bg-muted/60 px-4 py-3 text-sm tabular-nums">
                {previa.mudancas.map((i) => (
                  <li key={i.itemId}>
                    Item {i.itemId}: {i.anterior} → {i.novo}
                  </li>
                ))}
              </ul>
              <p className="text-sm">
                Apenas o CFOP muda na simulação. ICMS e os demais campos fiscais e comerciais são
                preservados na cópia. Isso não valida o processamento tributário do OMIE.
              </p>
              <p className="text-xs text-muted-foreground">
                Válida até {new Date(previa.expiraEm).toLocaleTimeString("pt-BR")}.
              </p>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-primary"
                  checked={aceite}
                  disabled={ocupado}
                  onChange={(e) => setAceite(e.target.checked)}
                />
                Conferi os códigos com a contabilidade e entendo que esta confirmação registra
                somente uma simulação.
              </label>
              <Button
                disabled={ocupado || !aceite}
                onClick={() =>
                  void executar(async () => {
                    await confirmar({ data: { previaId: previa.id, confirmar: true } });
                    setPrevia(null);
                    setAceite(false);
                    setSucesso(
                      "Simulação registrada na auditoria. Nenhum pedido foi alterado no OMIE.",
                    );
                  })
                }
              >
                Confirmar simulação
              </Button>
            </section>
          )}
        </>
      )}
      {erro && (
        <MimoAviso tom="erro" role="alert">
          {erro}
        </MimoAviso>
      )}
      {sucesso && <MimoAviso tom="ativo">{sucesso}</MimoAviso>}
    </section>
  );
}
