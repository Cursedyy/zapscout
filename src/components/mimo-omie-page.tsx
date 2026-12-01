import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  aplicarCfopTesteMimo,
  autorizarTesteCfopMimo,
  confirmarCfopMimo,
  consultarOmieMimo,
  prepararCfopMimo,
  statusOmieMimo,
} from "@/lib/mimo-omie.functions";
import { codigoOmieSchema, mudancasCfopSchema, type PreviaCfop } from "@/lib/mimo-omie";
import type { DiferencaOmie } from "@/lib/mimo-omie-escrita";
import { cn } from "@/lib/utils";
import { MimoCabecalho, MimoAviso, mimoCartao } from "./mimo-ui";

type Consulta = Awaited<ReturnType<typeof consultarOmieMimo>>;
function Diferencas({ itens }: { itens: DiferencaOmie[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-left text-sm" aria-label="Campos alterados além do CFOP">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="p-2 font-medium">
              Campo
            </th>
            <th scope="col" className="p-2 font-medium">
              Antes
            </th>
            <th scope="col" className="p-2 font-medium">
              Depois
            </th>
          </tr>
        </thead>
        <tbody>
          {itens.map((d) => (
            <tr key={d.caminho} className="border-t border-border">
              <td className="p-2">{d.caminho}</td>
              <td className="p-2 tabular-nums">{d.antes}</td>
              <td className="p-2 tabular-nums">{d.depois}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function MimoOmiePage() {
  const statusFn = useServerFn(statusOmieMimo),
    consultar = useServerFn(consultarOmieMimo);
  const preparar = useServerFn(prepararCfopMimo),
    confirmar = useServerFn(confirmarCfopMimo);
  const autorizar = useServerFn(autorizarTesteCfopMimo),
    aplicar = useServerFn(aplicarCfopTesteMimo);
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
  const [aceiteReal, setAceiteReal] = useState(false);
  const [codigoTeste, setCodigoTeste] = useState("");
  const [palavra, setPalavra] = useState("");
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
  const teste = status.data?.teste ?? null;
  // Enquanto nada chegou ao OMIE, a administração pode indicar (ou trocar) o pedido de teste.
  const podeAutorizar = !teste || ["autorizado", "expirado", "recusada"].includes(teste.estado);
  const liberado =
    !!previa &&
    !!teste &&
    teste.pedidoId === previa.pedidoId &&
    ["autorizado", "recusada"].includes(teste.estado);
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
          <section
            aria-label="Teste de alteração real"
            className={cn(mimoCartao, "space-y-3 text-sm")}
          >
            <h2 className="text-lg">Alteração real · um pedido de teste</h2>
            <p className="text-muted-foreground">
              A troca de CFOP só é enviada ao OMIE para um único pedido de teste, indicado pela
              administração. Depois do envio, o painel lê o pedido de novo e mostra tudo o que mudou
              além do CFOP, para a contabilidade conferir antes de liberar os demais pedidos.
            </p>
            {teste ? (
              <MimoAviso
                tom={
                  teste.estado === "aplicada" || teste.estado === "autorizado"
                    ? "ativo"
                    : teste.estado === "recusada" || teste.estado === "expirado"
                      ? "atencao"
                      : "erro"
                }
              >
                Pedido de teste {teste.pedidoId}: {teste.mensagem}
              </MimoAviso>
            ) : (
              <MimoAviso tom="neutro">Nenhum pedido de teste autorizado.</MimoAviso>
            )}
            {teste && teste.detalhe.length > 0 && <Diferencas itens={teste.detalhe} />}
            {status.data.administrador && podeAutorizar && (
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void executar(async () => {
                    const id = codigoOmieSchema.safeParse(Number(codigoTeste));
                    if (!id.success)
                      throw Error("Informe o código interno numérico do pedido de teste.");
                    if (palavra.trim().toUpperCase() !== "AUTORIZO")
                      throw Error("Digite AUTORIZO para confirmar o pedido de teste.");
                    await autorizar({ data: { pedidoId: id.data, confirmacao: "AUTORIZO" } });
                    setCodigoTeste("");
                    setPalavra("");
                    await status.refetch();
                    setSucesso(
                      `Pedido ${id.data} autorizado para o teste. Consulte o pedido, gere a prévia e aplique.`,
                    );
                  });
                }}
              >
                <label className="grid gap-1">
                  Código interno do pedido de teste
                  <Input
                    value={codigoTeste}
                    inputMode="numeric"
                    disabled={ocupado}
                    onChange={(e) => setCodigoTeste(e.target.value)}
                  />
                </label>
                <label className="grid gap-1">
                  Digite AUTORIZO para confirmar
                  <Input
                    value={palavra}
                    disabled={ocupado}
                    onChange={(e) => setPalavra(e.target.value)}
                  />
                </label>
                <Button variant="outline" disabled={ocupado || !codigoTeste.trim()}>
                  Autorizar pedido de teste
                </Button>
              </form>
            )}
          </section>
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
              {liberado && (
                <div className="space-y-3 rounded-xl border border-destructive/40 p-4">
                  <h3 className="font-medium">Aplicar de verdade no OMIE (pedido de teste)</h3>
                  <p className="text-sm">
                    Este é o pedido de teste autorizado. A alteração será gravada no OMIE uma única
                    vez, com os impostos de cada item enviados exatamente como estão hoje. Em seguida
                    o painel confere o pedido e lista qualquer outro campo que tenha mudado.
                  </p>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-primary"
                      checked={aceiteReal}
                      disabled={ocupado}
                      onChange={(e) => setAceiteReal(e.target.checked)}
                    />
                    Conferi os códigos com a contabilidade e quero alterar este pedido no OMIE agora.
                  </label>
                  <Button
                    variant="destructive"
                    disabled={ocupado || !aceiteReal}
                    onClick={() =>
                      void executar(async () => {
                        const r = await aplicar({ data: { previaId: previa.id, confirmar: true } });
                        setPrevia(null);
                        setPedido(null);
                        setAceite(false);
                        setAceiteReal(false);
                        await status.refetch();
                        if (r.resultado === "aplicada") setSucesso(r.mensagem);
                        else setErro(r.mensagem);
                      })
                    }
                  >
                    Aplicar no OMIE
                  </Button>
                </div>
              )}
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
