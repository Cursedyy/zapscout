import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Search, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MimoRastreamentoAviso } from "@/components/mimo-rastreamento-aviso";
import { MimoRastreamentoFrenet } from "@/components/mimo-rastreamento-frenet";
import {
  MimoAviso,
  MimoCabecalho,
  MimoSelo,
  mimoCampo,
  mimoCartao,
  type MimoTom,
} from "@/components/mimo-ui";
import { listarRastreamentoMimo } from "@/lib/mimo-rastreamento.functions";
import {
  statusEntrega,
  type FiltroRastreamento,
  type StatusEntrega,
} from "@/lib/mimo-rastreamento";
import { cn } from "@/lib/utils";

const inicial: FiltroRastreamento = {
  busca: "",
  status: null,
  inicio: null,
  fim: null,
  pagina: 1,
  porPagina: 20,
};
const dataHora = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

const TOM_ENTREGA: Record<StatusEntrega, MimoTom> = {
  faturado: "neutro",
  enviado: "atencao",
  entregue: "ativo",
};

export function MimoRastreamentoPage() {
  const listar = useServerFn(listarRastreamentoMimo);
  const [filtro, setFiltro] = useState(inicial);
  const [edicao, setEdicao] = useState(inicial);
  const [erroFiltro, setErroFiltro] = useState("");
  const consulta = useQuery({
    queryKey: ["mimo-rastreamento", filtro],
    queryFn: () => listar({ data: filtro }),
    retry: false,
  });
  const paginas = Math.max(1, Math.ceil((consulta.data?.total ?? 0) / filtro.porPagina));
  const resumo = useMemo(() => consulta.data?.itens ?? [], [consulta.data]);

  function aplicar(event: React.FormEvent) {
    event.preventDefault();
    if (edicao.inicio && edicao.fim && edicao.inicio > edicao.fim) {
      setErroFiltro("A data final deve ser igual ou posterior à data inicial.");
      return;
    }
    setErroFiltro("");
    setFiltro({ ...edicao, pagina: 1 });
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-8">
      <MimoCabecalho
        faixa="Pedidos e entregas"
        titulo="Rastreamento de entregas"
        icon={Truck}
        descricao="Acompanhe os pedidos da MiMo e consulte as movimentações das etiquetas vinculadas à Frenet."
      />

      {consulta.data?.disponivel && !consulta.data.frenet && (
        <MimoAviso tom="atencao">
          <strong>Rastreio externo indisponível.</strong> A conexão com a Frenet precisa estar
          configurada no servidor.
        </MimoAviso>
      )}

      <form
        onSubmit={aplicar}
        className={cn(mimoCartao, "grid gap-4 sm:grid-cols-2 lg:grid-cols-4")}
      >
        <label className="grid gap-1 text-sm sm:col-span-2 lg:col-span-1">
          Pedido, cliente, CNPJ ou código do serviço
          <div className="relative">
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              className="pl-9"
              value={edicao.busca}
              maxLength={100}
              onChange={(e) => setEdicao({ ...edicao, busca: e.target.value })}
            />
          </div>
        </label>
        <label className="grid gap-1 text-sm">
          Status
          <select
            className={mimoCampo}
            value={edicao.status ?? ""}
            onChange={(e) =>
              setEdicao({ ...edicao, status: (e.target.value || null) as StatusEntrega | null })
            }
          >
            <option value="">Todos</option>
            <option value="faturado">Preparando envio</option>
            <option value="enviado">Enviado</option>
            <option value="entregue">Entregue</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          Atualizados de
          <Input
            type="date"
            value={edicao.inicio ?? ""}
            onChange={(e) => setEdicao({ ...edicao, inicio: e.target.value || null })}
          />
        </label>
        <label className="grid gap-1 text-sm">
          Atualizados até
          <Input
            type="date"
            value={edicao.fim ?? ""}
            onChange={(e) => setEdicao({ ...edicao, fim: e.target.value || null })}
          />
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Aplicar filtros</Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setEdicao(inicial);
              setFiltro(inicial);
              setErroFiltro("");
            }}
          >
            Limpar filtros
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={consulta.isFetching}
            onClick={() => void consulta.refetch()}
          >
            Atualizar
          </Button>
        </div>
        {erroFiltro && (
          <MimoAviso tom="erro" role="alert" className="sm:col-span-2 lg:col-span-4">
            {erroFiltro}
          </MimoAviso>
        )}
      </form>

      <section aria-labelledby="entregas-encontradas" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="entregas-encontradas" className="text-lg">
            Entregas encontradas
          </h2>
          {consulta.data?.disponivel && (
            <span className="text-sm tabular-nums text-muted-foreground">
              {consulta.data.total} no total
            </span>
          )}
        </div>
        {consulta.data?.naoFaturados?.length ? (
          <MimoAviso tom="atencao" role="status">
            {consulta.data.naoFaturados.map((p) => (
              <p key={p.numero}>
                Pedido #{p.numero} ({p.cliente}) encontrado, mas ainda está{" "}
                {p.status === "confirmado" ? "confirmado" : "aguardando pagamento"}. Ele aparece
                aqui depois de faturado.
              </p>
            ))}
          </MimoAviso>
        ) : null}
        {consulta.isPending ? (
          <div role="status" className="grid gap-3">
            <div
              aria-hidden="true"
              className="h-40 rounded-2xl bg-muted motion-safe:animate-pulse"
            />
            <span className="sr-only">Carregando entregas…</span>
          </div>
        ) : consulta.isError ? (
          <div role="alert" className={cn(mimoCartao, "space-y-3 text-sm")}>
            <p className="text-destructive">Não foi possível carregar as entregas.</p>
            <Button variant="outline" onClick={() => void consulta.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : !consulta.data.disponivel ? (
          <MimoAviso tom="atencao">
            O cadastro canônico de pedidos está indisponível no momento.
          </MimoAviso>
        ) : resumo.length === 0 ? (
          <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center">
            <div className="max-w-md">
              <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-primary/15 text-primary">
                <Truck aria-hidden="true" className="size-6" />
              </div>
              <p className="font-medium">Nenhuma entrega encontrada</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Ajuste a busca ou os filtros para tentar novamente.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-3">
            {resumo.map((entrega) => (
              <article
                key={entrega.id}
                className={cn(
                  mimoCartao,
                  "grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] lg:items-center",
                )}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="link" className="h-auto p-0 text-base font-semibold">
                      <Link
                        to="/mimo/tira-pedido"
                        search={{ busca: String(entrega.numero) }}
                        aria-label={`Abrir pedido ${entrega.numero}`}
                      >
                        Pedido #{entrega.numero}
                      </Link>
                    </Button>
                    <MimoSelo tom={TOM_ENTREGA[entrega.status]}>
                      {statusEntrega(entrega.status)}
                    </MimoSelo>
                  </div>
                  <p className="mt-1 truncate font-medium" title={entrega.cliente}>
                    {entrega.cliente}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Atualizado em{" "}
                    <time dateTime={entrega.atualizadoEm}>
                      {dataHora.format(new Date(entrega.atualizadoEm))}
                    </time>
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Transportadora</dt>
                    <dd className="font-medium">{entrega.transportadora ?? "Não informada"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Código do serviço</dt>
                    <dd className="break-all font-mono text-xs">
                      {entrega.codigoServico ?? "Não informado"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Modalidade</dt>
                    <dd>{entrega.modalidade ?? "Não informada"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Prazo cotado</dt>
                    <dd>{entrega.prazo ?? "Não informado"}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-xs text-muted-foreground">Frete</dt>
                    <dd>{entrega.frete}</dd>
                  </div>
                </dl>
                <Button asChild variant="outline">
                  <Link to="/mimo/tira-pedido" search={{ busca: String(entrega.numero) }}>
                    Ver pedido
                  </Link>
                </Button>
                {consulta.data.frenet && (
                  <MimoRastreamentoFrenet
                    pedidoId={entrega.id}
                    codigoServico={entrega.codigoServicoFrenet}
                    podeVincular={consulta.data.frenet.podeVincular}
                  />
                )}
                {entrega.status !== "entregue" && (
                  <MimoRastreamentoAviso pedidoId={entrega.id} status={entrega.status} />
                )}
              </article>
            ))}
          </div>
        )}
        {consulta.data?.disponivel && consulta.data.total > 0 && (
          <nav
            aria-label="Paginação das entregas"
            className="flex flex-wrap items-center gap-3 pt-1"
          >
            <Button
              variant="outline"
              disabled={consulta.isFetching || filtro.pagina <= 1}
              onClick={() => setFiltro({ ...filtro, pagina: filtro.pagina - 1 })}
            >
              Anterior
            </Button>
            <span className="text-sm">
              Página {Math.min(filtro.pagina, paginas)} de {paginas}
            </span>
            <Button
              variant="outline"
              disabled={consulta.isFetching || filtro.pagina >= paginas}
              onClick={() => setFiltro({ ...filtro, pagina: filtro.pagina + 1 })}
            >
              Próxima
            </Button>
          </nav>
        )}
      </section>
    </div>
  );
}
