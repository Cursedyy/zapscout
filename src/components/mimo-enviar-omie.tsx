import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { dinheiro } from "@/lib/mimo-pedido";
import {
  enviarPedidoOmieMimo,
  pedidosNoOmieMimo,
  previaPedidoOmieMimo,
  type ResultadoEnvioOmie,
} from "@/lib/mimo-omie-pedido.functions";
import { MimoAviso, MimoSelo, mimoCampo } from "@/components/mimo-ui";

export type PedidoParaOmie = { id: string; versao: number; numero: number };

export const CHAVE_PEDIDOS_NO_OMIE = ["mimo-pedidos-no-omie"] as const;

/**
 * Etapa "No Omie": pedidos do painel que já estão no Omie (número do painel -> situação no Omie).
 * Só para quem fatura; null enquanto carrega, se falhar ou para os outros cargos.
 */
export function usePedidosNoOmie(habilitado: boolean) {
  const buscar = useServerFn(pedidosNoOmieMimo);
  const q = useQuery({
    queryKey: CHAVE_PEDIDOS_NO_OMIE,
    queryFn: () => buscar(),
    enabled: habilitado,
    retry: false,
    staleTime: 5 * 60_000,
  });
  return q.data?.disponivel ? q.data.porNumero : null;
}

/**
 * Prévia e envio de um pedido confirmado para os Pedidos de Venda do Omie, etapa "Faturar".
 * Nada é gravado no Omie antes do clique em "Criar pedido no Omie".
 */
export function MimoEnviarOmie({
  pedido,
  onFechar,
}: {
  pedido: PedidoParaOmie | null;
  onFechar: () => void;
}) {
  const previaFn = useServerFn(previaPedidoOmieMimo);
  const enviarFn = useServerFn(enviarPedidoOmieMimo);
  const previa = useQuery({
    queryKey: ["mimo-omie-previa", pedido?.id, pedido?.versao],
    queryFn: () => previaFn({ data: { id: pedido!.id, versao: pedido!.versao } }),
    enabled: !!pedido,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  const dados = previa.data?.disponivel ? previa.data : null;
  const [vendedor, setVendedor] = useState<string>("");
  const [conferido, setConferido] = useState(false);
  useEffect(() => {
    if (dados) setVendedor(dados.vendedorSugerido ? String(dados.vendedorSugerido) : "");
    setConferido(false);
  }, [dados]);
  const [resultado, setResultado] = useState<ResultadoEnvioOmie | null>(null);
  const client = useQueryClient();
  const enviar = useMutation({
    mutationFn: () =>
      enviarFn({
        data: {
          id: pedido!.id,
          versao: pedido!.versao,
          vendedor: vendedor ? Number(vendedor) : null,
          conferido,
          confirmar: true,
        },
      }),
    onSuccess: (r) => {
      setResultado(r);
      void client.invalidateQueries({ queryKey: CHAVE_PEDIDOS_NO_OMIE });
    },
  });
  const fechar = () => {
    if (enviar.isPending) return;
    setResultado(null);
    enviar.reset();
    onFechar();
  };
  const pronto = !!dados && !dados.enviado && !dados.bloqueios.length && !!dados.resumo;
  const faltaConferir = !!dados?.exigeConferencia && !conferido;

  return (
    <Dialog open={!!pedido} onOpenChange={(aberto) => !aberto && fechar()}>
      <DialogContent className="mimo-tira max-h-[85dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Enviar pedido #{pedido?.numero} ao Omie</DialogTitle>
          <DialogDescription>
            O pedido entra nos Pedidos de Venda do Omie, na etapa Faturar. A nota continua sendo
            emitida no Omie.
          </DialogDescription>
        </DialogHeader>

        {previa.isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Consultando o Omie…
          </p>
        )}
        {previa.isError && (
          <MimoAviso tom="erro" role="alert">
            {previa.error instanceof Error
              ? previa.error.message
              : "Não foi possível consultar o Omie."}
          </MimoAviso>
        )}
        {previa.data && !previa.data.disponivel && (
          <MimoAviso tom="erro" role="alert">
            {previa.data.mensagem}
          </MimoAviso>
        )}

        {resultado ? (
          <div className="grid gap-3">
            <MimoAviso tom="ativo">
              {resultado.jaExistia
                ? `Este pedido já estava no Omie como pedido nº ${resultado.numeroOmie}. Nada foi criado de novo.`
                : `Pedido nº ${resultado.numeroOmie} criado no Omie, na etapa Faturar.${resultado.clienteCadastrado ? " O cliente foi cadastrado no Omie." : ""}`}
            </MimoAviso>
            {resultado.totalOmie !== null && resultado.totalOmie !== resultado.totalPainel && (
              <MimoAviso tom="atencao" role="alert">
                Total no Omie: {dinheiro(resultado.totalOmie)}. No painel:{" "}
                {dinheiro(resultado.totalPainel)}. Confira o pedido no Omie antes de faturar.
              </MimoAviso>
            )}
          </div>
        ) : (
          dados && (
            <div className="grid gap-4 text-sm">
              {dados.enviado && (
                <MimoAviso tom={dados.enviado.cancelado ? "atencao" : "ativo"}>
                  Já está no Omie como pedido nº {dados.enviado.numero}
                  {dados.enviado.cancelado
                    ? " (cancelado no Omie)"
                    : dados.enviado.faturado
                      ? " (já faturado)"
                      : ""}
                  . Nada será criado de novo.
                </MimoAviso>
              )}
              {dados.bloqueios.map((b) => (
                <MimoAviso key={b} tom="erro" role="alert">
                  {b}
                </MimoAviso>
              ))}
              {dados.avisos.map((a) => (
                <MimoAviso key={a} tom="atencao">
                  {a}
                </MimoAviso>
              ))}
              {dados.cliente && (
                <div>
                  <h3 className="font-medium">Cliente</h3>
                  <p className="mt-1 flex flex-wrap items-center gap-2">
                    {dados.cliente.razaoSocial}
                    {dados.cliente.tipo === "existente" ? (
                      <MimoSelo tom="ativo">já cadastrado no Omie</MimoSelo>
                    ) : (
                      <MimoSelo tom="atencao">
                        será cadastrado ({dados.cliente.cidade}/{dados.cliente.uf}, dados da
                        Receita)
                      </MimoSelo>
                    )}
                  </p>
                </div>
              )}
              {dados.resumo && (
                <>
                  {dados.resumo.amostra && (
                    <MimoAviso tom="ativo">
                      Remessa de amostra grátis: itens com CFOP {dados.resumo.amostra.cfop},
                      categoria {dados.resumo.amostra.categoria}. Entra na etapa Faturar para o
                      financeiro conferir antes da nota.
                    </MimoAviso>
                  )}
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">Produto no Omie</TableHead>
                          <TableHead scope="col" className="text-right">
                            Qtd.
                          </TableHead>
                          <TableHead scope="col" className="text-right">
                            Unitário
                          </TableHead>
                          <TableHead scope="col" className="text-right">
                            Desconto
                          </TableHead>
                          <TableHead scope="col" className="text-right">
                            Total
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {dados.resumo.linhas.map((l, i) => (
                          <TableRow key={`${l.codigo}-${i}`}>
                            <TableCell>
                              <span className="font-mono text-xs">{l.codigo}</span> {l.descricao}
                              {l.brinde && (
                                <MimoSelo tom="neutro" className="ml-2">
                                  bonificação
                                </MimoSelo>
                              )}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {l.quantidade}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {dinheiro(l.unitario)}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {l.desconto ? dinheiro(l.desconto) : "—"}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {dinheiro(l.total)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Produtos</dt>
                      <dd className="tabular-nums">{dinheiro(dados.resumo.produtos)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Frete</dt>
                      <dd className="tabular-nums">{dinheiro(dados.resumo.frete)}</dd>
                    </div>
                    <div className="flex justify-between gap-2 font-medium">
                      <dt>Total</dt>
                      <dd className="tabular-nums">{dinheiro(dados.resumo.total)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Parcelas</dt>
                      <dd>
                        {dados.resumo.parcelas.descricao}
                        {dados.resumo.parcelas.lista ? " (lista de parcelas)" : ""}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Volumes</dt>
                      <dd>{dados.resumo.volumes || "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">Consumidor final</dt>
                      <dd>{dados.resumo.consumidorFinal ? "Sim (sem IE)" : "Não"}</dd>
                    </div>
                  </dl>
                  {dados.resumo.observacaoNf && (
                    <div>
                      <h3 className="font-medium">Observação da nota</h3>
                      <p className="mt-1 rounded-lg bg-muted p-2 text-xs">
                        {dados.resumo.observacaoNf}
                      </p>
                    </div>
                  )}
                  {dados.pedidosCliente.length > 0 && (
                    <div className="grid gap-2">
                      <h3 className="font-medium">
                        Pedidos deste cliente no Omie (últimos 60 dias)
                      </h3>
                      <ul className="grid gap-1">
                        {dados.pedidosCliente.map((p) => (
                          <li key={p.numero} className="flex flex-wrap items-center gap-2">
                            nº {p.numero} · {p.incluidoEm.split("-").reverse().join("/")} ·{" "}
                            {dinheiro(p.total)} · {p.etapa}
                            {p.suspeito && (
                              <MimoSelo tom="atencao">
                                {p.total === dados.resumo!.total ? "mesmo valor" : "em aberto"}
                              </MimoSelo>
                            )}
                          </li>
                        ))}
                      </ul>
                      {dados.exigeConferencia && (
                        <label className="flex items-start gap-2 rounded-lg border border-border p-2">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={conferido}
                            onChange={(e) => setConferido(e.target.checked)}
                            disabled={enviar.isPending}
                          />
                          <span>
                            Conferi: este pedido ainda não foi lançado à mão no Omie (não é nenhum
                            dos pedidos marcados acima).
                          </span>
                        </label>
                      )}
                    </div>
                  )}
                  <label className="grid gap-1">
                    <span className="font-medium">Vendedor no Omie</span>
                    <select
                      className={mimoCampo}
                      value={vendedor}
                      onChange={(e) => setVendedor(e.target.value)}
                      disabled={enviar.isPending}
                    >
                      <option value="">Sem vendedor</option>
                      {dados.vendedores.map((v) => (
                        <option key={v.codigo} value={v.codigo}>
                          {v.nome}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-muted-foreground">
                      {dados.responsavelNome
                        ? `Responsável no painel: ${dados.responsavelNome}.`
                        : "Pedido sem responsável no painel."}
                      {!dados.vendedorSugerido &&
                        " Nenhum vendedor do Omie com esse nome: escolha na lista."}
                    </span>
                  </label>
                </>
              )}
              {enviar.isError && (
                <MimoAviso tom="erro" role="alert">
                  {enviar.error instanceof Error ? enviar.error.message : "O envio falhou."}
                </MimoAviso>
              )}
            </div>
          )
        )}

        <DialogFooter>
          <Button variant="outline" onClick={fechar} disabled={enviar.isPending}>
            Fechar
          </Button>
          {!resultado && pronto && (
            <Button onClick={() => enviar.mutate()} disabled={enviar.isPending || faltaConferir}>
              {enviar.isPending ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Send aria-hidden="true" />
              )}
              Criar pedido no Omie
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
